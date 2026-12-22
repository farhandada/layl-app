/** A refusal with the words and status a circle's routes answer with. */
export class CircleError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}
