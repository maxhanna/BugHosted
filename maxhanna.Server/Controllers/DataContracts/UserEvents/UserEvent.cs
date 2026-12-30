using maxhanna.Server.Controllers.DataContracts.Users;

namespace maxhanna.Server.Controllers.DataContracts.UserEvents
{
    public class UserEvent
    {
        public int Id { get; set; }
        public int UserId { get; set; }
        public User? User { get; set; }
        public string? EventType { get; set; }
        public string? EventText { get; set; }
        public int? ReferenceId { get; set; }
        public string? ReferenceType { get; set; }
        public string? ReferenceFileName { get; set; }
        public DateTime CreatedAt { get; set; }
    }
}
