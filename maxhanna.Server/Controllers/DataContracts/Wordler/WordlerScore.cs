using maxhanna.Server.Controllers.DataContracts.Users;

namespace maxhanna.Server.Controllers.DataContracts.Wordler
{
	public class WordlerScore
	{
		public int Id { get; set; }
		public User? User { get; set; }
		public int Score { get; set; }
		public int Attempts {get; set; }
		public int GuessCount { get; set; }
		public int Time { get; set; }
		public DateTime Submitted { get; set; }
		public int Difficulty { get; set; }
		/// <summary>
		/// The submitting browser's offset east of UTC, so the one-score-a-day guard
		/// compares calendar days in the hero's own time zone, as the leaderboard does.
		/// </summary>
		public int? UtcOffsetMinutes { get; set; }
	}

	public class WordlerPendingScoreRequest
	{
		public int UserId { get; set; }
		public int Difficulty { get; set; }
		public int TotalEnterPresses { get; set; }
	}
}
