import { User } from "./user";

// One trophy awarded to one user today.
export class TrophyAward {
  user?: User;
  trophyName?: string;
  date?: string | null;

  constructor(user?: User, trophyName?: string, date?: string | null) {
    this.user = user;
    this.trophyName = trophyName;
    this.date = date;
  }
}
