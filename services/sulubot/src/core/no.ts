/** An answer that says no, with words the person can read. */
export class No extends Error { constructor(public code: number, message: string) { super(message); } }
