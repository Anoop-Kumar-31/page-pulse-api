# Page Pulse — Architecture for Scale

**Target load:** 10,000 audits/day · bursts of 500 concurrent requests · customer-facing response-time SLA
**Baseline:** current `page-pulse-api` — single Node/Express instance, in-process `node-cache`, in-process `express-rate-limit`, global `p-limit` concurrency gate, synchronous Axios+Cheerio fetch-and-parse inline in the request handler, deployed on Render.

---

## 0. What the numbers actually mean

10,000/day is only **~0.12 req/s average** — trivial. The design problem isn't throughput, it's **variance**: 500 concurrent in a burst is ~4,000x the average rate. A system sized for the average will fall over on the burst; a system sized for the burst is wildly over-provisioned for 23 hours of the day. That tension is the actual design driver, and it rules out one option immediately: **you cannot hold 500 synchronous connections open, each blocked on an unbounded external HTTP fetch (page load time is outside your control), and still hit a tight SLA.** Some form of admission control / async fallback is mandatory, not optional polish.

The second constraint the current code already reveals: `node-cache`, `express-rate-limit`, and `p-limit` are all **per-process state**. The instant you run more than one instance to absorb the burst, cache hit rate collapses (each replica has its own cache), rate limits become N-times looser than configured (each replica counts independently), and the concurrency gate stops being global (each replica happily runs 10 more requests). Horizontal scaling is fake until that state moves out of the process.

---

## 1. Architecture Document

### 1.1 Components

| Component | Role |
|---|---|
| **Edge / Load Balancer** | TLS termination, coarse IP-based abuse throttling, routes to API tier |
| **API tier** (stateless, N replicas, autoscaled on request rate) | Validation (Zod), cache lookup, admission control, enqueue on miss, holds connection for fast path or returns `202 + jobId` |
| **Redis — cache** | Shared TTL cache of audit results, keyed by normalized URL |
| **Redis — rate limit** | Distributed sliding-window counters, replaces in-process `express-rate-limit` |
| **Job queue** (BullMQ on Redis) | Holds audit jobs on cache miss; FIFO with per-domain concurrency caps |
| **Worker tier** (stateless, M replicas, autoscaled on queue depth) | Pulls jobs, does the Axios fetch + Cheerio parse, writes result |
| **Redis — job/result store** | Job status (`queued`/`running`/`done`/`failed`) + result payload, short TTL |
| **Dead-letter queue** | Jobs that exhaust retries (persistent target failure) land here for inspection, don't silently vanish |
| **Observability stack** | Structured logs (Pino, unchanged) shipped centrally; metrics (Prometheus-style); traces correlated by the existing `X-Request-ID` |

### 1.2 Diagram
![scale-up](scale-up.png)

### 1.3 Data flow

**Cache hit (majority case once warm):** API tier hits Redis cache directly, returns in single-digit milliseconds. No queue involvement. This is the path that should absorb most of a burst if popular URLs repeat.

**Cache miss, system under SLA budget:** API tier enqueues a job, holds the client connection, polls the result store on a short interval (or subscribes via Redis pub/sub for lower latency), and returns the result synchronously once the worker finishes — same response shape as today. Bounded by the existing `REQUEST_TIMEOUT` (8s) plus small overhead.

**Cache miss, system over the admission threshold (this is the burst-handling path):** instead of holding the connection, the API tier immediately returns `202 Accepted` with a `jobId` and a `GET /audit/:jobId` polling endpoint (plus `Retry-After` header). The job is already enqueued; the client just gets the "wait" pushed to them instead of the server holding 500 sockets open. This is the mechanism that actually protects the SLA under a 500-concurrent spike — you shed *connection-holding*, not *work*.

The threshold for switching between these two modes is a live queue-depth/age check (e.g., "if the oldest queued job is older than X seconds, or queue depth exceeds Y, go async") — not a static config, since it needs to reflect current worker throughput.

### 1.4 Queueing strategy

- **Single FIFO job queue**, no priority tiers needed at this volume.
- **Per-domain concurrency cap enforced inside each worker** (e.g., max 5 in-flight requests to any one target domain across the whole worker fleet, tracked via a Redis-backed semaphore keyed by domain) — this is the fix for the current global `p-limit` gate, which has no concept of "domain," so one slow/hanging target site can quietly consume the entire concurrency budget and starve every other audit in flight.
- **Retry policy:** transient failures (timeout, 5xx, connection reset) retried with exponential backoff, capped at 3 attempts. Validation errors (bad URL) and definitive 4xx from the target are not retried. Audits are read-only GETs, so at-least-once processing is safe — no idempotency hazard from a retried fetch.
- **Dead-letter queue** for exhausted retries, so persistent failures are visible and inspectable rather than silently dropped or infinitely retried.
- **Backpressure:** the queue itself is not rate-limited (it can absorb an arbitrarily deep backlog); the *admission control at the API tier* is what protects the SLA by deciding when to stop holding connections and start handing out job IDs instead.

### 1.5 Where state lives

| State | Location | Why not in the API process |
|---|---|---|
| Audit result cache | Redis (shared) | `node-cache` today is per-instance — with N replicas, cache hit rate drops roughly 1/N and each replica re-fetches the same URL independently |
| Rate-limit counters | Redis (shared) | `express-rate-limit` in-memory today means N replicas silently multiply the effective per-IP limit by N |
| Job/queue state | Redis (BullMQ) | Needs to survive an API-tier restart/deploy and be visible to a different worker than the one that will eventually pick it up |
| Job results (pending pickup) | Redis, short TTL | Small JSON payloads, no need for a heavier object store at this volume |
| Everything else in the API and worker processes | Nothing — stateless | This is what makes horizontal autoscaling actually work; either tier can be killed and restarted without losing anything but in-flight work, which the queue already protects |

---

## 2. Technology Decision Record

| Decision | Chosen | Rejected alternative | Why |
|---|---|---|---|
| **Cache backend** | Redis (shared) | Keep `node-cache` | `node-cache` is per-process. The moment you run >1 API replica (required to survive a 500-concurrent burst), cache coherence breaks and hit rate craters. Redis is a small ops add given a queue backend is needed anyway. |
| **Rate limiting** | Redis-backed sliding window (e.g. `rate-limiter-flexible`) | Keep `express-rate-limit` in-memory | Same per-process problem — with N replicas the real limit becomes N× the configured one, silently. A distributed limiter is required the moment you scale horizontally, not a nice-to-have. |
| **Queue** | BullMQ (Redis-backed) | Managed queue (SQS/Pub-Sub) | Redis is already a hard dependency for cache and rate limiting, so BullMQ reuses that infrastructure and gives retries/backoff/DLQ out of the box with low ops overhead for a small team. **Caveat:** if traffic later grows 10–100×, a fully managed queue removes the Redis-as-single-dependency risk and is worth revisiting — flagged, not dismissed. |
| **Request model** | Hybrid: synchronous fast path with load-based fallback to `202 + poll` | Fully async-only (every request returns a job ID) | Fully async is simpler to reason about but forces every API consumer to implement polling/webhooks even for the common case (cache hit, fast target site) where an immediate response is fine and preferred. The hybrid preserves the current simple contract for callers most of the time and only degrades under real load. |
| **Concurrency control** | Per-domain semaphore inside workers, on top of overall worker-pool capacity | Keep the single global `p-limit` gate | A global gate has no notion of "domain" — one slow or hanging target site can occupy the entire concurrency budget and stall every other in-flight audit. Per-domain bulkheading isolates that failure to the one bad domain. |
| **Deploy platform for this tier structure** | Platform with independently-scaled fleets and blue/green rollout (e.g. Fly.io, ECS Fargate, or K8s HPA) | Stay on Render as-is | API and worker tiers now have different scaling signals (request rate vs. queue depth) and different resource profiles. Render is a fine choice for a single service and is not being dismissed for simplicity's sake elsewhere in the stack — but decoupled autoscaling and true zero-downtime canary rollout are harder to express on it once there are two independently-scaled fleets. |

---

## 3. Failure Mode Analysis

### 1. A slow/unresponsive target domain exhausts fetch concurrency, starving unrelated audits
**Mechanism:** the current global `p-limit` gate treats all outbound fetches identically. A target site that hangs (not timing out cleanly, just slow) can occupy multiple of the limited concurrency slots for the full `REQUEST_TIMEOUT` window, and if many audit requests happen to target that domain in a burst, the whole worker pool stalls waiting on one bad actor.
**Mitigation:** per-domain concurrency cap (Section 1.4) plus a circuit breaker per domain — after a threshold of consecutive timeouts/failures for a given domain, short-circuit further requests to it for a cooldown window and fail fast instead of consuming a slot. The existing `REQUEST_TIMEOUT` is necessary but not sufficient on its own; it bounds one request's worst case, not the pool's.

### 2. Redis becomes a single point of failure across cache, rate-limiting, and the queue
**Mechanism:** once Redis is the shared backing store for three different subsystems, an outage or memory-pressure eviction storm on Redis takes down cache, rate limiting, *and* the queue simultaneously — a much bigger blast radius than any one of those failing alone.
**Mitigation:** run Redis with managed failover/replication (not a single node), and — more importantly — design each caller for graceful degradation rather than hard failure: cache lookup failure should fail open to "treat as miss" (slower, not broken), rate-limiter failure should fail open rather than blocking all traffic, and only the queue (which genuinely needs durability) should be treated as a hard dependency. Logically separating cache/rate-limit/queue into separate Redis logical DBs (or instances) also isolates a memory-pressure eviction problem in one from affecting the others.

### 3. A 500-concurrent burst outpaces worker capacity and silently breaches the SLA
**Mechanism:** without admission control, the API tier would try to hold all 500 connections open waiting on synchronous results, timing many of them out or queuing them invisibly behind the concurrency gate — from the client's perspective this looks like the service being down, not busy.
**Mitigation:** the sync/async hybrid in Section 1.3 is the primary defense — above a live queue-depth/age threshold, the API tier stops holding connections and returns `202 + jobId` immediately, which is a fast, well-defined response instead of a slow or timed-out one. This is backed by autoscaling the worker tier on queue depth (not just CPU, since fetch-bound work doesn't spike CPU) so the backlog actually drains rather than growing indefinitely.

*(Worth flagging separately, outside the top three: the service fetches arbitrary user-supplied URLs server-side with no SSRF protection visible in the current code — no check against internal/private IP ranges. That's a security gap rather than a scale failure mode, but it becomes higher-stakes once the service is customer-facing at volume, and is worth a fix regardless of this scaling work.)*

---

## 4. Observability & Rollback Plan

### What to monitor

**Per API replica (RED metrics):**
- Request rate, error rate (4xx vs 5xx split), latency p50/p95/p99 — tracked separately for the sync fast path and the `202` async path, since blending them hides SLA breaches
- Cache hit ratio (leading indicator of load actually reaching the queue)
- Current admission-control mode (sync vs. degraded-to-async) and how often it flips — frequent flipping means the threshold is miscalibrated

**Queue / worker tier:**
- Queue depth and **age of the oldest queued job** (age matters more than depth — depth can be fine if jobs are draining fast) — this is the single most important leading indicator for SLA risk
- Worker throughput (jobs/sec) and per-job duration
- Retry rate and DLQ arrival rate, broken down by target domain (surfaces which domains are actually problematic)
- Per-domain circuit breaker state (open/closed/half-open counts)

**Infrastructure:**
- Redis: memory usage, eviction rate, connection count, replication lag
- Autoscaler state: current replica counts for API and worker tiers vs. configured max (hitting max repeatedly means capacity planning needs revisiting, not just more alerts)

**Alert thresholds (starting points, tune from real traffic):**
- p95 latency (sync path) exceeds the SLA target for 5 consecutive minutes → page
- Oldest-job age exceeds the SLA async-fallback budget for 2 minutes → page
- 5xx rate exceeds 2% over 5 minutes → page
- Redis memory above 80% or any eviction activity → warn, escalate to page if sustained
- Worker autoscaler pinned at max replicas for 10+ minutes → warn (capacity ceiling reached)
- DLQ arrival rate spike (e.g., >5 jobs/min) → warn (likely a systemic target-side or network issue, not isolated bad URLs)

### Rollback plan

- **Deploy strategy:** blue/green or canary at the platform level — route a small percentage of traffic (or just the async/worker path first, since it's lower-risk to validate) to the new version, watch the error-rate and latency metrics above for a defined burn-in window (e.g., 5–10 minutes) before shifting full traffic.
- **Automatic rollback trigger:** if error rate or p95 latency regresses beyond a defined threshold during the canary window, auto-revert to the previous image/version rather than waiting for a human to notice — the metrics already needed for alerting double as the rollback signal.
- **Compatibility during rollback:** because API and worker tiers are now separately deployed, a rollback of one must not break jobs already enqueued in the format the *other* version expects — job payload schema changes need to be additive/backward-compatible for at least one deploy cycle, so an old worker can still process a job enqueued by a new API tier and vice versa.
- **Fast lever independent of a full rollback:** since the sync/async threshold and per-domain concurrency caps are runtime config (not code), a bad deploy that's really a *tuning* problem (e.g., new code makes fetches slower, tipping the SLA) can sometimes be mitigated immediately by lowering the admission-control threshold, buying time without a full redeploy.
- **Graceful shutdown carries over:** the existing `SIGTERM` drain-and-wait handler in the current code remains correct and necessary here — it should just be applied to both the API and worker tiers, not only the API, so a rolling deploy of workers doesn't drop in-flight audit jobs.