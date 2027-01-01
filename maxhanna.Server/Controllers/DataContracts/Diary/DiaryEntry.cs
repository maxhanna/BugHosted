namespace maxhanna.Server.Controllers.DataContracts.Diary
{
	public class DiaryEntry
	{
		public int Id { get; set; }
		public int UserId { get; set; }
		public string Entry { get; set; } = string.Empty;
		public List<int> FileIds { get; set; } = new();
		public DateTime Date { get; set; }
		public DateTime? UpdatedAt { get; set; }
	}

	public class DiaryEntryRequest
	{
		public int UserId { get; set; }
		public string? Search { get; set; }
	}

	public class DiarySaveRequest
	{
		public int UserId { get; set; }
		public string Entry { get; set; } = string.Empty;
		public List<int>? FileIds { get; set; }
	}
}
