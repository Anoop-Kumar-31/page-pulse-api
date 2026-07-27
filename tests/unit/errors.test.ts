import { ApiError, ValidationError, TimeoutError, FetchError, ConcurrencyError } from '../../src/types/errors';

describe('Custom Error Classes', () => {
  describe('ApiError', () => {
    it('sets statusCode, code and message correctly', () => {
      const err = new ApiError('Something went wrong', 500, 'INTERNAL_ERROR');
      expect(err.message).toBe('Something went wrong');
      expect(err.statusCode).toBe(500);
      expect(err.code).toBe('INTERNAL_ERROR');
      expect(err).toBeInstanceOf(Error);
      expect(err).toBeInstanceOf(ApiError);
    });

    it('stores optional details', () => {
      const details = { field: 'url', issue: 'invalid' };
      const err = new ApiError('bad', 400, 'VALIDATION_ERROR', details);
      expect(err.details).toEqual(details);
    });
  });

  describe('ValidationError', () => {
    it('has correct status code and error code', () => {
      const err = new ValidationError('Invalid input');
      expect(err.statusCode).toBe(422);
      expect(err.code).toBe('VALIDATION_ERROR');
      expect(err).toBeInstanceOf(ApiError);
      expect(err).toBeInstanceOf(ValidationError);
    });
  });

  describe('TimeoutError', () => {
    it('formats the message with the URL', () => {
      const err = new TimeoutError('https://slow.example.com');
      expect(err.statusCode).toBe(504);
      expect(err.code).toBe('TIMEOUT');
      expect(err.message).toContain('https://slow.example.com');
      expect(err).toBeInstanceOf(ApiError);
    });
  });

  describe('FetchError', () => {
    it('has correct status code and error code', () => {
      const err = new FetchError('Connection refused');
      expect(err.statusCode).toBe(502);
      expect(err.code).toBe('FETCH_ERROR');
    });
  });

  describe('ConcurrencyError', () => {
    it('has correct status code and error code', () => {
      const err = new ConcurrencyError();
      expect(err.statusCode).toBe(503);
      expect(err.code).toBe('TOO_MANY_CONCURRENT_REQUESTS');
    });
  });
});
