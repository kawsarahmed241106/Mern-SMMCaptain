// An error whose message is safe to show to the browser.
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
    this.expose = true;
  }
}

export const badRequest = message => new HttpError(400, message);
export const unauthorized = (message = 'Sign in again to continue.') => new HttpError(401, message);
export const forbidden = (message = 'Site admin access is required.') => new HttpError(403, message);
export const notFound = message => new HttpError(404, message);
export const conflict = message => new HttpError(409, message);
