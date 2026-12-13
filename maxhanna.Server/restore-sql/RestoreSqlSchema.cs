using Microsoft.Extensions.Logging;
using MySqlConnector;

namespace maxhanna.Server.RestoreSql;

/// <summary>
/// Applies every .sql file in ./restore-sql. Nothing calls this on server start;
/// uncomment the call in Program.cs when the database needs the tables.
/// Each .sql file must use CREATE TABLE IF NOT EXISTS.
/// </summary>
public static class RestoreSqlSchema
{
    public static async Task EnsureCreatedAsync(
        string? connectionString,
        ILogger? logger = null,
        string? schemaFolder = null)
    {
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            logger?.LogWarning("No database connection string: SQL schemas were not applied.");
            return;
        }

        var folder = schemaFolder ?? Path.Combine(AppContext.BaseDirectory, "restore-sql");
        if (!Directory.Exists(folder))
        {
            logger?.LogWarning("SQL schema folder not found: {Folder}", folder);
            return;
        }

        var files = Directory.GetFiles(folder, "*.sql", SearchOption.TopDirectoryOnly)
            .OrderBy(path => path, StringComparer.OrdinalIgnoreCase)
            .ToList();
        if (files.Count == 0)
        {
            logger?.LogWarning("No .sql files found in {Folder}", folder);
            return;
        }

        try
        {
            await using var conn = new MySqlConnection(connectionString);
            await conn.OpenAsync();

            foreach (var file in files)
            {
                try
                {
                    logger?.LogInformation("Applying SQL schema file {File}", Path.GetFileName(file));
                    var script = await File.ReadAllTextAsync(file);
                    foreach (var statement in ReadStatements(script))
                    {
                        await using var cmd = new MySqlCommand(statement, conn);
                        await cmd.ExecuteNonQueryAsync();
                    }
                }
                catch (Exception ex)
                {
                    logger?.LogError(ex, "Could not apply SQL schema file {File}", file);
                }
            }
        }
        catch (Exception ex)
        {
            logger?.LogError(ex, "Could not open the database to apply SQL schemas.");
        }
    }

    /// <summary>Simple CREATE TABLE files: drop -- comments, then split on ;.</summary>
    private static IEnumerable<string> ReadStatements(string script)
    {
        var lines = script.Replace("\r\n", "\n").Split('\n');
        var sql = string.Join("\n", lines.Where(line => !line.TrimStart().StartsWith("--")));
        return sql.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(statement => !string.IsNullOrWhiteSpace(statement));
    }
}
