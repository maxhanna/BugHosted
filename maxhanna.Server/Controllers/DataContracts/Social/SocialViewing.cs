namespace maxhanna.Server.Controllers.DataContracts.Social
{
  /// <summary>The topic one user says they are reading now.</summary>
  public class SocialViewingRequest
  {
    public int UserId { get; set; }
    /// <summary>The open topic, or 0 for the whole board.</summary>
    public int TopicId { get; set; }
    /// <summary>The group board, or 0 for general Social.</summary>
    public int ChatId { get; set; }
  }

  public class SocialViewer
  {
    public int UserId { get; set; }
    public string? Username { get; set; }
    public DateTime UpdatedAt { get; set; }
  }

  public class SocialViewingResponse
  {
    public int Count { get; set; }
    public List<SocialViewer> Users { get; set; } = new();
  }
}
