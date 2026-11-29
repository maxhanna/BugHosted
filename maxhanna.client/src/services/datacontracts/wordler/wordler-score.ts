import { User } from "../user/user";

export interface WordlerScore {
  id?: number;
  user: User;
  score: number;
  attempts: number;
  guessCount: number;
  time: number;
  submitted?: Date;
  difficulty: number;
  /** Minutes east of UTC when the score was sent; the server's day guard uses it. */
  utcOffsetMinutes?: number;
}
