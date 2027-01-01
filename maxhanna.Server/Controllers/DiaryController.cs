using maxhanna.Server.Controllers.DataContracts.Diary;
using Microsoft.AspNetCore.Mvc;
using MySqlConnector;

namespace maxhanna.Server.Controllers
{
	[ApiController]
	[Route("[controller]")]
	public class DiaryController : ControllerBase
	{
		private readonly Log _log;
		private readonly IConfiguration _config;

		public DiaryController(Log log, IConfiguration config)
		{
			_log = log;
			_config = config;
		}

		[HttpPost("/Diary/GetEntries", Name = "GetDiaryEntries")]
		public async Task<IActionResult> GetEntries([FromBody] DiaryEntryRequest req)
		{
			if (req == null || req.UserId <= 0)
			{
				return BadRequest("A user is required.");
			}
			string sql = @"SELECT id, user_id, entry, file_ids, date, updated_at
				FROM maxhanna.diary
				WHERE user_id = @UserId";
			if (!string.IsNullOrWhiteSpace(req.Search))
			{
				sql += " AND entry LIKE CONCAT('%', @Search, '%')";
			}
			sql += " ORDER BY date DESC, id DESC;";
			try
			{
				await using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
				await conn.OpenAsync();
				await using var cmd = new MySqlCommand(sql, conn);
				cmd.Parameters.AddWithValue("@UserId", req.UserId);
				if (!string.IsNullOrWhiteSpace(req.Search))
				{
					cmd.Parameters.AddWithValue("@Search", req.Search.Trim());
				}
				await using var rdr = await cmd.ExecuteReaderAsync();
				var entries = new List<DiaryEntry>();
				while (await rdr.ReadAsync())
				{
					entries.Add(new DiaryEntry
					{
						Id = rdr.GetInt32(0),
						UserId = rdr.GetInt32(1),
						Entry = rdr.IsDBNull(2) ? string.Empty : rdr.GetString(2),
						FileIds = ParseFileIds(rdr.IsDBNull(3) ? null : rdr.GetString(3)),
						Date = rdr.GetDateTime(4),
						UpdatedAt = rdr.IsDBNull(5) ? null : rdr.GetDateTime(5)
					});
				}
				return Ok(entries);
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred while fetching Diary entries. " + ex.Message, req.UserId, "DIARY", true);
				return StatusCode(500, "An error occurred while fetching diary entries.");
			}
		}

		[HttpPost("/Diary/Create", Name = "CreateDiaryEntry")]
		public async Task<IActionResult> Create([FromBody] DiarySaveRequest req)
		{
			if (req == null || req.UserId <= 0)
			{
				return BadRequest("A user is required.");
			}
			if (string.IsNullOrWhiteSpace(req.Entry))
			{
				return BadRequest("Entry cannot be empty.");
			}
			try
			{
				await using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
				await conn.OpenAsync();
				await using var cmd = new MySqlCommand(
					@"INSERT INTO maxhanna.diary (user_id, entry, file_ids, date, updated_at)
					  VALUES (@UserId, @Entry, @FileIds, UTC_TIMESTAMP(), UTC_TIMESTAMP());
					  SELECT LAST_INSERT_ID();", conn);
				cmd.Parameters.AddWithValue("@UserId", req.UserId);
				cmd.Parameters.AddWithValue("@Entry", req.Entry.Trim());
				cmd.Parameters.AddWithValue("@FileIds", SerializeFileIds(req.FileIds));
				var newId = Convert.ToInt32(await cmd.ExecuteScalarAsync());
				return Ok(newId);
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred while creating a Diary entry. " + ex.Message, req.UserId, "DIARY", true);
				return StatusCode(500, "An error occurred while saving the diary entry.");
			}
		}

		[HttpPost("/Diary/Update/{id}", Name = "UpdateDiaryEntry")]
		public async Task<IActionResult> Update(int id, [FromBody] DiarySaveRequest req)
		{
			if (req == null || req.UserId <= 0)
			{
				return BadRequest("A user is required.");
			}
			if (string.IsNullOrWhiteSpace(req.Entry))
			{
				return BadRequest("Entry cannot be empty.");
			}
			try
			{
				await using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
				await conn.OpenAsync();
				await using var cmd = new MySqlCommand(
					@"UPDATE maxhanna.diary
					  SET entry = @Entry, file_ids = @FileIds, updated_at = UTC_TIMESTAMP()
					  WHERE id = @Id AND user_id = @UserId", conn);
				cmd.Parameters.AddWithValue("@Id", id);
				cmd.Parameters.AddWithValue("@UserId", req.UserId);
				cmd.Parameters.AddWithValue("@Entry", req.Entry.Trim());
				cmd.Parameters.AddWithValue("@FileIds", SerializeFileIds(req.FileIds));
				if (await cmd.ExecuteNonQueryAsync() > 0)
				{
					return Ok();
				}
				return NotFound();
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred while updating a Diary entry. " + ex.Message, req.UserId, "DIARY", true);
				return StatusCode(500, "An error occurred while updating the diary entry.");
			}
		}

		[HttpDelete("/Diary/{id}", Name = "DeleteDiaryEntry")]
		public async Task<IActionResult> Delete([FromBody] int userId, int id)
		{
			if (userId <= 0)
			{
				return BadRequest("A user is required.");
			}
			try
			{
				await using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
				await conn.OpenAsync();
				await using var cmd = new MySqlCommand("DELETE FROM maxhanna.diary WHERE id = @Id AND user_id = @UserId", conn);
				cmd.Parameters.AddWithValue("@Id", id);
				cmd.Parameters.AddWithValue("@UserId", userId);
				if (await cmd.ExecuteNonQueryAsync() > 0)
				{
					return Ok();
				}
				return NotFound();
			}
			catch (Exception ex)
			{
				_ = _log.Db("An error occurred while deleting a Diary entry. " + ex.Message, userId, "DIARY", true);
				return StatusCode(500, "An error occurred while deleting the diary entry.");
			}
		}

		private static List<int> ParseFileIds(string? raw)
		{
			if (string.IsNullOrWhiteSpace(raw))
			{
				return new List<int>();
			}
			return raw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
				.Select(part => int.TryParse(part, out var id) ? id : 0)
				.Where(id => id > 0)
				.ToList();
		}

		private static string SerializeFileIds(IEnumerable<int>? fileIds)
		{
			if (fileIds == null)
			{
				return string.Empty;
			}
			return string.Join(',', fileIds.Where(id => id > 0).Distinct());
		}
	}
}
