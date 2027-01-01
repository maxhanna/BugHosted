namespace maxhanna.Server.Controllers.DataContracts.Notepad
{
	public class CreateNote
	{
		public CreateNote(int userId, string note, List<int>? fileIds = null)
		{
			this.userId = userId;
			this.note = note;
			this.fileIds = fileIds;
		}
		public int userId { get; set; }
		public string note { get; set; }
		public List<int>? fileIds { get; set; }
	}
}
