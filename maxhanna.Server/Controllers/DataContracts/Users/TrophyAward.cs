namespace maxhanna.Server.Controllers.DataContracts.Users
{
	/// <summary>One trophy awarded to one user, for the "Trophies awarded today" widget.</summary>
	public class TrophyAward
	{
		public User? User { get; set; }
		public string? TrophyName { get; set; }
		public DateTime? Date { get; set; }
	}
}
