using System.Collections.Concurrent;
using System.Data;
using System.Diagnostics;
using System.Net;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using maxhanna.Server.Controllers.DataContracts;
using maxhanna.Server.Controllers.DataContracts.Files;
using maxhanna.Server.Controllers.DataContracts.Notification;
using maxhanna.Server.Controllers.DataContracts.Social;
using maxhanna.Server.Controllers.DataContracts.Topics;
using maxhanna.Server.Controllers.DataContracts.Users;
using maxhanna.Server.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using MySqlConnector;
using ImageMagick;
using Xabe.FFmpeg;

namespace maxhanna.Server.Controllers
{
    [ApiController]
    [Route("[controller]")]
    public class FileController : ControllerBase
    {
        private readonly Log _log;
        private readonly IConfiguration _config;
        private readonly FirebaseNotificationService _firebaseNotificationService;
        private readonly string _connectionString;
        private static readonly ConcurrentDictionary<int, (User User, DateTime CachedAt)> _userCache = new();
        private static readonly TimeSpan _userCacheTtl = TimeSpan.FromMinutes(5);
        private static DateTime _lastUserCacheCleanup = DateTime.UtcNow;
        private readonly string _baseTarget = "E:/Dev/maxhanna/maxhanna.client/src/assets/Uploads/";
        private readonly string _logo = "https://bughosted.com/assets/logo.jpg";
        private static readonly HashSet<string> BookSitemapExtensions =
            new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
            "pdf", "epub", "txt", "doc", "docx", "docm", "dot", "dotx", "dotm", "rtf", "odt"
        };
        private static readonly HashSet<string> RomExtensions =
            new HashSet<string>(StringComparer.OrdinalIgnoreCase)
        {
        "32x", "adf", "atr", "bin", "cas", "ccd", "cdi", "chd", "ciso", "crt", "cso",
        "cue", "d64", "d81", "d82", "dsk", "elf", "fds", "fig", "gba", "gb", "gbc", "gz",
        "gcm", "gen", "gg", "g64", "img", "ipf", "iso", "md", "mdf", "n64", "zso",
        "nds", "nes", "nib", "pbp", "prg", "pzx", "rvz", "sap", "sfc", "sgx",
        "sms", "smc", "smd", "snes", "st", "tap", "t64", "tzx", "vb", "v64",
        "ws", "wsc", "xfd", "z64", "zip", "zx", "ndd", "cia", "3ds"
        };
        private static readonly HashSet<string> GeneralFileTypes =
            new(StringComparer.OrdinalIgnoreCase)
        {
    "32x","3ds","3fr","3g2","3gp","669","7z","7zip",

    // A
    "a","aac","accdb","ace","acsm","adf","aif","aiff","alac","amr","amv","apk",
    "app","appx","arj","arw","asc","asf","asm","asx","astc","atr","au","avif",
    "avro","avi","awb","azw","azw3",

    // B
    "bak","bash","bay","bik","bin","biab","blend","bmp","bpk","bson","bz","bz2",
    "bvh",

    // C
    "cab","caf","cap","cas","ccd","cda","cdi","cdr","cer","cfg","chd","chm",
    "ciso","class","clj","cljs","cmd","com","conf","cpp","cr2","crt","crw","cs",
    "csr","css","csv","cue","cur","cxx",

    // D
    "dae","dart","dat","db","dbf","dcr","deb","dds","der","dib","dmg","dmp",
    "dng","doc","docx","drf","drc","drw","ds_store","dss","dv","dvi","dwg","dxf",

    // E
    "ear","ecw","eip","elf","emf","env","epub","erf","exe","exr",

    // F
    "f","f4a","f4b","f4p","f4v","fb2","fbx","fcs","fff","fig","fits","flac",
    "flc","fli","flv","frm",
    
    // G
    "gcm","gcode","gdb","geojson","gif","glb","gltf",
    "gpg","gpkg","gpx","graphql","gsm","gz",

    // H
    "h","h264","hdr","heic","heif","hqx","htm","html","hpp","hdf","hdf5",

    // I
    "icc","icns","ico","iiq","img","imgpart","indd","ini","ipf","ipa","iso","it",
    "itp","ivf",

    // J
    "jar","java","jbig","jbig2","jks","jl","jls","jng","jp2","j2k","jpf","jpx",
    "jpeg","jpg","js","json","jsonl","jsx","jxr",

    // K
    "k25","kdc","key","kml","kmz","kt","kts",

    // L
    "latex","less","lit","lnk","lock","log","lua","lz","lz4","lzma",

    // M
    "m","m2ts","m2v","m3u","m3u8","m4a","m4b","m4p","m4v","map","markdown","md",
    "mdb","mdf","mdc","mef","midi","mid","mif","mjs","mkv","ml","mm","mobi",
    "mod","mos","mov","mp3","mp4","mpa","mpc","mpeg","mpg","mpp","mpt","mrw",
    "msi","msix","msm","msp","mts","mtm","mxf","mxp","mjp","mjpg",

    // N
    "n64","ndd","nds","ndjson","nds","nef","nes","nfo","nib","nii","nki","nks","nrg",
    "nrw","nsf","nsv","nut",

    // O
    "obj","odb","odf","odg","odp","ods","odt","oga","ogg","ogm","ogv","opus",
    "orf","otf","out","obm",

    // P
    "p12","p7b","p7c","pam","parquet","pas","pbm","pcap","pcx","pdb","pdf",
    "pef","pem","pfb","pfa","pgm","php","pict","pkg","pl","plist","ply","pm",
    "png","pnm","pot","potx","ppam","pps","ppsx","ppt","pptx","prc","prg","ps",
    "ps1","psb","psd","psm1","pst","ptx","pub","pvr","pzx","piskel",

    // Q
    "qcow","qcow2","qfx","qif","qt","qxp",

    // R
    "r","ra","raf","ram","rar","raw","rb","reg","rm","rmf","rmvb","rmi","rpm",
    "rs","rtf","rvz","ras",

    // S
    "s3m","sass","sav","sap","sb2","sb3","scala","scm","scss","sd2","sdc","sdd","sdf",
    "sdw","sgf","sgi","sgl","sgm","sgml","sgx","sh","shtml","sid","sit","sitx",
    "skp","sldm","sldx","sln","slx","smc","smd","smf","sms","snes","snd","so","sql",
    "sqlite","sqlite3","sr2","srf","srw","st","step","stl","stm","sty","svg",
    "svgz","swf","swp","sys",

    // T
    "tab","tar","tbz","tbz2","tex","tga","tgz","tif","tiff","toast","toml","ts",
    "tsv","tta","txt","txw","tzx",

    // U
    "uax","udf","ufo","uf2","ult","umap","unity3d","url","usdz",

    // V
    "v64","vbs","vcd","vcs","vdf","vdi","vhd","vhdx","viv","vmdk","voc","vox",
    "vpk","vrml","vsd","vsdx","vss","vst","vtt",

    // W
    "wad","war","wav","wbmp","wdp","webm","webmanifest","webp","wma","wmf",
    "wmv","woff","woff2","wpd","wpl","wrl","ws","wsc",

    // X
    "x3d","xap","xbm","xcf","xhtml","xla","xlam","xls","xlsx","xlt","xltx","xfd",
    "xml","xmf","xmi","xmp","xpm","xps","xslt","xvid","xz",

    // Y
    "yaml","yml","yuv",

    // Z
    "z","z64","zfs","zip","zoo","zst","zx",
    // ======================
    // ROMs / Disk images
    // ======================
    "32x","adf","atr","bin","cas","ccd","cdi","chd","ciso","crt","cso","cue","d64",
    "d81","d82","dsk","elf","fds","fig","gba","gb","gbc","gcm","gen","gg","g64","gz",
    "img","ipf","iso","md","mdf","n64","nds","nes","nib","pbp","prg","pzx",
    "rvz","sap","sfc","sgx","sms","smc","smd","snes","st","tap","t64","tzx",
    "vb","v64","ws","wsc","xfd","z64","zso","zx","ndd"
            };
        private static readonly HashSet<string> AcceptedFileTypes =
          new(RomExtensions.Concat(GeneralFileTypes), StringComparer.OrdinalIgnoreCase);
        private static readonly HashSet<string> AllowedUploadExtensions =
          new(RomExtensions.Concat(new[]
          {
            "jpg", "jpeg", "png", "gif", "bmp", "webp", "avif", "tif", "tiff", "ico", "heic", "heif",
            "mp3", "wav", "ogg", "flac", "aac", "m4a", "m4b", "wma", "opus", "aiff", "mid", "midi", "amr",
            "mp4", "webm", "avi", "mov", "mkv", "wmv", "flv", "m4v", "mpg", "mpeg", "3gp", "ogv", "m2ts", "mts",
            "pdf", "epub", "mobi", "azw", "azw3", "txt", "md", "rtf", "doc", "docx", "docm", "dot", "dotx", "dotm",
            "odt", "ods", "odp", "xls", "xlsx", "xlsm", "ppt", "pptx", "pptm", "csv", "tsv",
            "zip", "7z", "rar", "tar", "gz", "bz2", "xz", "tgz"
          }), StringComparer.OrdinalIgnoreCase);
        private static readonly HashSet<string> Cores = new HashSet<string> {
 "fceumm"
, "gambatte"
, "mgba"
, "genesis_plus_gx"
, "snes9x"
, "picodrive"
, "mupen64plus_next"
, "parallel_n64"
, "mednafen_psx"
, "mednafen_psx_hw"
, "pcsx_rearmed"
, "duckstation"
, "melonds"
, "nds"
, "psp"
, "ppsspp"
, "dolphin"
, "flycast"
, "dreamcast"
, "naomi"
, "prosystem"
, "opera"
, "3do"
, "genesis"
, "megadrive"
, "blastem", "segaMS", "smsplus"
, "pcsx2"
, "ps2"
, "lrps2"
, "gamecube"
, "gc"
, "wii"
, "gba"
, "gbc"
, "gbx"
, "gb"
, "yabause"
, "beetle_saturn"
, "kronos_saturn"
, "segaSaturn"
, "sega_saturn"
, "mame2003_plus"
, "fbneo"
, "desmume", "desmume2015"
, "mednafen_vb"
, "stella2014"
, "handy"
, "virtualjaguar"
, "gearcoleco"
, "puae"
, "dosbox"
, "vitaquake3"
, "vice_x64"
};
        private readonly SitemapService _sitemap;
        private const string SessionTokenHeader = "Encrypted-UserId";
        private const string SessionTokenCookie = "BHUserToken";

        public FileController(Log log, IConfiguration config, FirebaseNotificationService firebaseNotificationService, SitemapService sitemap)
        {
            _log = log;
            _config = config;
            _firebaseNotificationService = firebaseNotificationService;
            _sitemap = sitemap;
            _connectionString = config.GetValue<string>("ConnectionStrings:maxhanna") ?? "";
            var configPath = config.GetValue<string>("FileUploads:BasePath") ?? "";
            if (string.IsNullOrWhiteSpace(configPath))
            {
                var serverDir = Path.GetDirectoryName(System.Reflection.Assembly.GetExecutingAssembly().Location) ?? ".";
                configPath = Path.Combine(serverDir, "..", "..", "..", "..", "maxhanna.client", "src", "assets", "Uploads");
            }
            _baseTarget = Path.GetFullPath(configPath).Replace("\\", "/");
            if (!_baseTarget.EndsWith("/")) _baseTarget += "/";
            try { Directory.CreateDirectory(_baseTarget); } catch { }
            //_ = _log.Db($"FileController initialized. Upload target: {_baseTarget}", null, "FILE", true);

            var ffmpegPath = config.GetValue<string>("FileUploads:FFmpegPath") ?? "E:\\ffmpeg-latest-win64-static\\bin";
            if (Directory.Exists(ffmpegPath))
            {
                FFmpeg.SetExecutablesPath(ffmpegPath);
            }
        }

        private string ReadSessionToken()
        {
            string token = Request.Headers[SessionTokenHeader].ToString();
            if (string.IsNullOrWhiteSpace(token))
                token = Request.Cookies[SessionTokenCookie] ?? string.Empty;
            return token.Trim();
        }

        /// <summary>Checks a session token and returns its user id, or null when the token is missing or invalid.</summary>
        protected virtual async Task<int?> ValidateSessionTokenAsync(string connectionString, string token)
        {
            return await Log.ValidateSessionUserId(connectionString, token);
        }

        private async Task<int?> GetAuthenticatedUserIdAsync()
        {
            string token = ReadSessionToken();
            if (string.IsNullOrWhiteSpace(token)) return null;
            return await ValidateSessionTokenAsync(_connectionString, token);
        }

        private IActionResult AccessDenied()
        {
            return Unauthorized(new { error = "Access Denied." });
        }

        private IActionResult FileForbidden()
        {
            return StatusCode(StatusCodes.Status403Forbidden, new { error = "You do not have permission to modify this file." });
        }

        protected virtual async Task<(bool Found, int OwnerId, string SharedWith)> GetFileOwnershipAsync(string connectionString, int fileId)
        {
            await using var conn = new MySqlConnection(connectionString);
            await conn.OpenAsync();
            await using var cmd = new MySqlCommand(
                "SELECT user_id, shared_with FROM maxhanna.file_uploads WHERE id = @fileId LIMIT 1", conn);
            cmd.Parameters.AddWithValue("@fileId", fileId);
            await using var reader = await cmd.ExecuteReaderAsync();
            if (!await reader.ReadAsync()) return (false, 0, string.Empty);
            int ownerId = reader.IsDBNull(0) ? 0 : reader.GetInt32(0);
            string sharedWith = reader.IsDBNull(1) ? string.Empty : reader.GetString(1);
            return (true, ownerId, sharedWith);
        }

        /// <summary>
        /// Visibility clause for directory and file listings. Anonymous callers
        /// (no valid session, id 0) only see public rows: the owner/shared checks
        /// must never match the anonymous placeholder id.
        /// </summary>
        internal static string BuildCallerVisibilityCondition(int callerId)
        {
            if (callerId <= 0) return " AND f.is_public = 1 ";
            return " AND (f.is_public = 1 OR f.user_id = @userId OR (f.shared_with_json IS NOT NULL AND f.shared_with_json != '' AND JSON_CONTAINS(f.shared_with_json, CAST(@userId AS JSON)))) ";
        }

        protected virtual async Task<(bool Found, bool CanView)> GetFileVisibilityAsync(string connectionString, int fileId, int userId)
        {
            await using var conn = new MySqlConnection(connectionString);
            await conn.OpenAsync();
            await using var cmd = new MySqlCommand(@"
                SELECT CASE
                    WHEN is_public = 1
                        OR (@UserId > 0 AND (
                            user_id = @UserId
                            OR (shared_with IS NOT NULL AND shared_with != '' AND FIND_IN_SET(@UserId, shared_with) > 0)
                            OR (shared_with_json IS NOT NULL AND shared_with_json != '' AND JSON_CONTAINS(shared_with_json, CAST(@UserId AS JSON)))
                        ))
                    THEN 1 ELSE 0 END
                FROM maxhanna.file_uploads
                WHERE id = @FileId
                LIMIT 1", conn);
            cmd.Parameters.AddWithValue("@FileId", fileId);
            cmd.Parameters.AddWithValue("@UserId", userId);
            var result = await cmd.ExecuteScalarAsync();
            if (result == null || result == DBNull.Value) return (false, false);
            return (true, Convert.ToInt32(result) != 0);
        }

        private static bool CanAccessOwnedFile(int callerId, (bool Found, int OwnerId, string SharedWith) ownership, bool allowShared = false)
        {
            if (!ownership.Found) return false;
            if (ownership.OwnerId == callerId) return true;
            if (!allowShared || string.IsNullOrWhiteSpace(ownership.SharedWith)) return false;
            return ownership.SharedWith
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                .Any(id => int.TryParse(id, out int sharedId) && sharedId == callerId);
        }

        [HttpPost("/File/GetDirectory/", Name = "GetDirectory")]
        public async Task<DirectoryResults?> GetDirectory(
          [FromBody] User? user,
          [FromQuery] string? directory,
          [FromQuery] string? visibility,
          [FromQuery] string? ownership,
          [FromQuery] string? search,
          [FromQuery] int page = 1,
          [FromQuery] int pageSize = 10,
          [FromQuery] int? fileId = null,
          [FromQuery] List<string>? fileType = null,
          [FromQuery] bool showHidden = false,
          [FromQuery] string sortOption = "Latest",
          [FromQuery] bool showFavouritesOnly = false,
          [FromQuery] bool forceSameDirectory = false,
          [FromQuery] bool includeRomMetadata = false,
          [FromQuery] List<string>? actualCore = null,
          [FromQuery] bool? isNSFWAllowed = false,
          [FromQuery] string? bookFilter = null,
          [FromQuery] bool includeFolders = false,
          [FromQuery] bool idsOnly = false
        )
        {
            int? sessionUserId = await GetAuthenticatedUserIdAsync();
            user = sessionUserId.HasValue ? new User(sessionUserId.Value) : null;
            int callerId = sessionUserId ?? 0;
            string callerVisibilityCondition = BuildCallerVisibilityCondition(callerId);

            if (string.IsNullOrEmpty(directory))
            {
                directory = _baseTarget;
            }
            else
            {
                directory = Path.Combine(_baseTarget, WebUtility.UrlDecode(directory));
                if (!directory.EndsWith("/"))
                {
                    directory += "/";
                }
            }

            if (!ValidatePath(directory!))
            {
                _ = _log.Db($"Directory invalid : {directory}", null, "FILE", true);
                return null;
            }
            int totalCount = 0;
            try
            {
                List<FileEntry> fileEntries = new List<FileEntry>();
                List<string> normalizedFileTypes = GetNormalizedTypes(fileType, AcceptedFileTypes);
                List<string> normalizedActualCores = GetNormalizedTypes(actualCore, Cores);
                string combinedTypeCoreCondition = BuildFileTypeAndCoreCondition(normalizedFileTypes, normalizedActualCores, Cores, includeFolders);
                bool nsfwAllowed = isNSFWAllowed ?? false;
                bool isIdMatch = sortOption == "Id Match";
                string fileIdCondition = fileId.HasValue && !isIdMatch ? " AND f.id = @fileId" : "";
                bool isRomSearch = !(actualCore?.Count > 0) || includeRomMetadata;
                string visibilityCondition = string.IsNullOrEmpty(visibility) || visibility.ToLower() == "all" ? "" : visibility.ToLower() == "public" ? " AND f.is_public = 1 " : " AND f.is_public = 0 ";
                string ownershipCondition = string.IsNullOrEmpty(ownership) || ownership.ToLower() == "all" ? "" : ownership.ToLower() == "others" ? " AND f.user_id != @userId " : " AND f.user_id = @userId ";
                string hiddenCondition = "";
                string favouritesCondition = showFavouritesOnly
                  ? " AND f.id IN (SELECT file_id FROM file_favourites WHERE user_id = @userId) "
                  : "";
                // Book-scoped filters (only meaningful inside the Books tree).
                // 'library' mirrors the books "My Library" view: only items
                // the caller explicitly added (registered files AND folders)
                // plus items shared with them. Folders are NOT auto-included
                // here — an unadded folder must stay hidden in this view.
                // 'community' mirrors the catalog: public books plus books
                // shared with the caller. Folders stay visible there so the
                // public tree remains navigable (unregistered folders are the
                // only way to reach the public books inside them).
                // Unregistered book-format files are included naturally since
                // the directory itself already lists them.
                string folderEscape = includeFolders ? "f.is_folder = 1 OR " : "";
                string bookFilterCondition = "";
                if (!string.IsNullOrWhiteSpace(bookFilter))
                {
                    bookFilter = bookFilter.ToLowerInvariant();
                    if (bookFilter == "library")
                    {
                        bookFilterCondition = $@" AND (f.id IN (SELECT b.file_id FROM maxhanna.book_library b WHERE b.user_id = @userId)
                                    OR (f.shared_with IS NOT NULL AND f.shared_with != '' AND FIND_IN_SET(@userId, f.shared_with) > 0)) ";
                    }
                    else if (bookFilter == "community")
                    {
                        bookFilterCondition = $@" AND ({folderEscape}f.is_public = 1
                                    OR (f.shared_with IS NOT NULL AND f.shared_with != '' AND FIND_IN_SET(@userId, f.shared_with) > 0)) ";
                    }
                }
                string orderBy = GetOrderBy(search, sortOption, isRomSearch, fileId);
                int offset = (page - 1) * pageSize;
                //Console.WriteLine($"DEBUG GetDirectory: combinedTypeCoreCondition: {combinedTypeCoreCondition}, showHidden: {showHidden}, showFavouritesOnly: {showFavouritesOnly}, sortOption: {sortOption}, includeRomMetadata: {includeRomMetadata}, fileId: {(fileId.HasValue ? fileId.Value.ToString() : "null")}");

                using (var connection = new MySqlConnection(_connectionString))
                {
                    connection.Open();
                    hiddenCondition = await GetHiddenCondition(showHidden, hiddenCondition);
                    (string searchCondition, List<MySqlParameter> baseSearchParams) = await GetWhereCondition(search, user, fileId, nsfwAllowed, forceSameDirectory, directory);
                    var countParams = baseSearchParams.Select(p => (MySqlParameter)p.Clone()).ToList();
                    string countCommandSql = $@"
                        SELECT COUNT(*)
                        FROM maxhanna.file_uploads f     
                        {(actualCore?.Count > 0 ? @" 
                        LEFT JOIN maxhanna.rom_igdb_enrichment rigdb ON rigdb.file_id = f.id 
                        LEFT JOIN maxhanna.rom_system_overrides rso ON rso.file_id = f.id " : "")}
                        WHERE 1=1 
                            {((fileId.HasValue && !isIdMatch || !string.IsNullOrWhiteSpace(search)) ? "" : " AND f.folder_path = @folderPath ")}
                            {callerVisibilityCondition}
                            {searchCondition}
                            {combinedTypeCoreCondition}
                            {visibilityCondition}
                            {ownershipCondition}
                            {hiddenCondition}
                            {favouritesCondition}
                            {bookFilterCondition}
                            {fileIdCondition}
                        ";
                    //Console.WriteLine($"Count SQL: {countCommandSql}");
                    var countCmd = new MySqlCommand(countCommandSql, connection);

                    countCmd.Parameters.AddWithValue("@folderPath", directory);
                    countCmd.Parameters.AddWithValue("@userId", user?.Id ?? 0);
                    foreach (var p in countParams)
                    {
                        countCmd.Parameters.Add(p);
                    }
                    if (fileId.HasValue && !isIdMatch)
                    {
                        countCmd.Parameters.AddWithValue("@fileId", fileId.Value);
                    }
                    totalCount = Convert.ToInt32(await countCmd.ExecuteScalarAsync());

                    if (fileId.HasValue && !isIdMatch)
                    {
                        page = 1;
                        offset = 0;
                        pageSize = 1;
                    }

                    if (idsOnly)
                    {
                        var idCommand = new MySqlCommand($@"
                            SELECT f.id AS fileId
                            FROM maxhanna.file_uploads f
                            {(actualCore?.Count > 0 ? @"LEFT JOIN maxhanna.rom_igdb_enrichment rigdb ON rigdb.file_id = f.id
                            LEFT JOIN maxhanna.rom_system_overrides rso ON rso.file_id = f.id " : "")}
                            WHERE 1=1
                              {((fileId.HasValue && !isIdMatch || !string.IsNullOrWhiteSpace(search)) ? "" : " AND f.folder_path = @folderPath ")}
                              {callerVisibilityCondition}
                              {searchCondition}
                              {combinedTypeCoreCondition}
                              {visibilityCondition}
                              {ownershipCondition}
                              {hiddenCondition}
                              {favouritesCondition}
                              {bookFilterCondition}
                              {fileIdCondition}
                              {orderBy}
                            LIMIT @pageSize OFFSET @offset;", connection);
                        foreach (var param in baseSearchParams.Select(p => (MySqlParameter)p.Clone())) idCommand.Parameters.Add(param);
                        idCommand.Parameters.AddWithValue("@folderPath", directory);
                        idCommand.Parameters.AddWithValue("@userId", user?.Id ?? 0);
                        idCommand.Parameters.AddWithValue("@pageSize", pageSize);
                        idCommand.Parameters.AddWithValue("@offset", offset);
                        if (fileId.HasValue) idCommand.Parameters.AddWithValue("@fileId", fileId.Value);
                        using (var idReader = await idCommand.ExecuteReaderAsync())
                        {
                            while (await idReader.ReadAsync()) fileEntries.Add(new FileEntry { Id = idReader.GetInt32("fileId") });
                        }
                        return new DirectoryResults { TotalCount = totalCount, CurrentDirectory = directory.Replace(_baseTarget, ""), Page = page, PageSize = pageSize, Data = fileEntries };
                    }

                    var extraParameters = baseSearchParams.Select(p => (MySqlParameter)p.Clone()).ToList();
                    string sqlCommand = $@" 
                        SELECT
                            f.id AS fileId,
                            f.file_name AS FileName,
                            f.given_file_name AS GivenFileName,
                            f.is_folder AS IsFolder,
                            f.is_public AS IsPublic,
                            f.file_size AS FileSize,
                            f.file_type AS FileType,
                            f.upload_date AS Date,
                            f.last_access AS LastAccess,
                            f.access_count AS AccessCount,
                            f.user_id AS UserId
                            {(orderBy.Contains("comment_count") ? ", (SELECT COUNT(*) FROM comments c WHERE c.file_id = f.id) AS comment_count " : "")}
                        FROM maxhanna.file_uploads f  
                            {(actualCore?.Count > 0 ? @" 
                            LEFT JOIN maxhanna.rom_igdb_enrichment rigdb ON rigdb.file_id = f.id 
                            LEFT JOIN maxhanna.rom_system_overrides rso ON rso.file_id = f.id " : "")}
                        WHERE 1=1
                            {((fileId.HasValue && !isIdMatch || !string.IsNullOrWhiteSpace(search)) ? "" : " AND f.folder_path = @folderPath ")}
                            {callerVisibilityCondition}
                            {searchCondition}
                            {combinedTypeCoreCondition}
                            {visibilityCondition}
                            {ownershipCondition}
                            {hiddenCondition}
                            {favouritesCondition}
                            {bookFilterCondition}
                            {fileIdCondition} 
                            {orderBy} 
                        LIMIT @pageSize OFFSET @offset;";
                    //Console.WriteLine($"fileId {fileId}, offset {offset}, pageSize {pageSize}, page {page}, folder path {directory}. command: " + sqlCommand);
                    var command = new MySqlCommand(sqlCommand, connection);

                    foreach (var param in extraParameters)
                    {
                        command.Parameters.Add(param);
                    }
                    command.Parameters.AddWithValue("@folderPath", directory);
                    command.Parameters.AddWithValue("@userId", user?.Id ?? 0);
                    command.Parameters.AddWithValue("@pageSize", pageSize);
                    command.Parameters.AddWithValue("@offset", offset);
                    if (fileId.HasValue)
                    {
                        command.Parameters.AddWithValue("@fileId", fileId.Value);
                    }

                    using (var reader = command.ExecuteReader())
                    {
                        while (reader.Read())
                        {
                            var fileIdValue = reader.IsDBNull("fileId") ? 0 : reader.GetInt32("fileId");

                            var fileEntry = new FileEntry
                            {
                                Id = fileIdValue,
                                FileName = reader.IsDBNull("FileName") ? null : reader.GetString("FileName"),
                                GivenFileName = reader.IsDBNull("GivenFileName") ? null : reader.GetString("GivenFileName"),
                                IsFolder = !reader.IsDBNull("IsFolder") && reader.GetBoolean("IsFolder"),
                                Visibility = reader.IsDBNull("IsPublic") ? "Private" : (reader.GetBoolean("IsPublic") ? "Public" : "Private"),
                                FileSize = reader.IsDBNull("FileSize") ? 0 : reader.GetInt32("FileSize"),
                                FileType = reader.IsDBNull("FileType") ? null : reader.GetString("FileType"),
                                Date = reader.IsDBNull("Date") ? DateTime.MinValue : reader.GetDateTime("Date"),
                                LastAccess = reader.IsDBNull("LastAccess") ? null : reader.GetDateTime("LastAccess"),
                                AccessCount = reader.IsDBNull("AccessCount") ? 0 : reader.GetInt32("AccessCount"),
                            };

                            var userIdVal = reader.IsDBNull("UserId") ? 0 : reader.GetInt32("UserId");
                            fileEntry.User = new User(userIdVal);


                            fileEntries.Add(fileEntry);
                        }
                    }

                    DirectoryResults result = new DirectoryResults
                    {
                        TotalCount = totalCount,
                        CurrentDirectory = directory.Replace(_baseTarget, ""),
                        Page = page,
                        PageSize = pageSize,                            Data = fileEntries
                    };
                    //_ = _log.Db($"DEBUG GetDirectory: userId={user?.Id}, fileId={fileId}, hiddenCondition={(string.IsNullOrWhiteSpace(hiddenCondition) ? "OFF" : "ON")}", user?.Id ?? 0, "FILE", true);
                    return result;
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db($"error:{ex}", null, "FILE", true);
                return null;
            }
        }
        private IEnumerable<string> GetCandidateStoredFileNames(string fileName)
        {
            var candidateNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            {
                Path.GetFileName(fileName)
            };

            var extension = Path.GetExtension(fileName);
            var baseName = Path.GetFileNameWithoutExtension(fileName);

            if (IsImageFileExtension(extension) || IsGifFileExtension(extension))
            {
                candidateNames.Add($"{baseName}.webp");
            }
            else if (IsVideoFileExtension(extension))
            {
                candidateNames.Add($"{baseName}.webm");
            }
            else if (IsAudioFileExtension(extension))
            {
                candidateNames.Add($"{baseName}.mp4");
            }

            return candidateNames;
        }

        private static bool IsImageFileExtension(string? extension)
        {
            var normalized = extension?.Trim().ToLowerInvariant();
            return new[] { ".jpg", ".jpeg", ".png", ".bmp" }.Contains(normalized);
        }

        private static bool IsGifFileExtension(string? extension)
        {
            var normalized = extension?.Trim().ToLowerInvariant();
            return normalized == ".gif";
        }

        private static bool IsVideoFileExtension(string? extension)
        {
            var normalized = extension?.Trim().ToLowerInvariant();
            return new[] { ".mp4", ".avi", ".mov", ".wmv", ".flv", ".mkv" }.Contains(normalized);
        }

        private static bool IsAudioFileExtension(string? extension)
        {
            var normalized = extension?.Trim().ToLowerInvariant();
            return new[] { ".mp3", ".wav", ".ogg", ".flac", ".aac", ".m4a", ".wma", ".opus" }.Contains(normalized);
        }

        [HttpPost("/File/CheckNames/")]
        public async Task<Dictionary<string, bool>> CheckNames([FromBody] List<string> names, [FromQuery] string directory)
        {
            var result = new Dictionary<string, bool>();
            if (string.IsNullOrEmpty(directory))
            {
                directory = _baseTarget;
            }
            else
            {
                directory = Path.Combine(_baseTarget, WebUtility.UrlDecode(directory));
                if (!directory.EndsWith("/"))
                {
                    directory += "/";
                }
            }

            if (!ValidatePath(directory!))
            {
                _ = _log.Db($"Directory invalid : {directory}", null, "FILE", true);
                return result;
            }

            using (var connection = new MySqlConnection(_connectionString))
            {
                await connection.OpenAsync();
                foreach (var name in names)
                {
                    var candidateNames = GetCandidateStoredFileNames(name).ToList();
                    var exists = false;

                    foreach (var candidateName in candidateNames)
                    {
                        var sql = "SELECT 1 FROM maxhanna.file_uploads WHERE folder_path = @folderPath AND file_name = @fileName LIMIT 1";
                        using var cmd = new MySqlCommand(sql, connection);

                        cmd.Parameters.AddWithValue("@folderPath", directory);
                        cmd.Parameters.AddWithValue("@fileName", candidateName);

                        using var reader = await cmd.ExecuteReaderAsync();
                        exists = reader.HasRows;
                        if (exists)
                        {
                            break;
                        }
                    }

                    result[name] = exists;
                }
            }
            return result;
        }

        private static void GetIdsFromResults(List<FileEntry> fileEntries, out List<int> fileIds, out List<string> fileIdsParameters)
        {
            fileIds = fileEntries.Select(f => f.Id).ToList();
            fileIdsParameters = new List<string>();
            for (int i = 0; i < fileIds.Count; i++)
            {
                fileIdsParameters.Add($"@fileId{i}");
            }
        }

        private static async Task<string> GetHiddenCondition(bool showHidden, string hiddenCondition)
        {
            if (!showHidden)
            {
                hiddenCondition = " AND NOT EXISTS (SELECT 1 FROM maxhanna.hidden_files hf WHERE hf.user_id = @userId AND hf.file_id = f.id) ";
            }

            return hiddenCondition;
        }

        private static List<string> GetNormalizedTypes(
            List<string>? fileType,
            IReadOnlySet<string> allowedTypes)
        {
            var normalized = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            if (fileType == null) return normalized.ToList();

            foreach (var ft in fileType)
            {
                if (string.IsNullOrWhiteSpace(ft)) continue;

                var parts = ft.Split(',', StringSplitOptions.RemoveEmptyEntries);
                foreach (var p in parts)
                {
                    var ext = p.Trim()
                               .TrimStart('.')
                               .ToLowerInvariant();

                    if (allowedTypes.Contains(ext))
                    {
                        normalized.Add(ext);
                    }
                }
            }

            return normalized.ToList();
        }

        private static string GetOrderBy(string? search, string sortOption, bool isRomSearch, int? fileId = null)
        {
            string orderBy = "";
            switch (sortOption)
            {
                case "Latest":
                    orderBy = "ORDER BY f.upload_date DESC";
                    break;
                case "Oldest":
                    orderBy = "ORDER BY f.upload_date ASC";
                    break;
                case "Random":
                    orderBy = "ORDER BY RAND()";
                    break;
                case "Most Views":
                    orderBy = "ORDER BY f.access_count DESC";
                    break;
                case "Filesize ASC":
                    orderBy = "ORDER BY f.file_size ASC";
                    break;
                case "Filesize DESC":
                    orderBy = "ORDER BY f.file_size DESC";
                    break;
                case "Last Updated ASC":
                    orderBy = "ORDER BY f.last_updated ASC";
                    break;
                case "Last Updated DESC":
                    orderBy = "ORDER BY f.last_updated DESC";
                    break;
                case "Last Access":
                    orderBy = "ORDER BY f.last_access DESC, f.upload_date DESC";
                    break;
                case "Most Comments":
                    orderBy = "ORDER BY comment_count DESC";
                    break;
                case "A-Z":
                    orderBy = "ORDER BY given_file_name ASC, file_name ASC";
                    break;
                case "Z-A":
                    orderBy = "ORDER BY given_file_name DESC, file_name DESC";
                    break;
                case "Id Match":
                    orderBy = fileId.HasValue
                        ? "ORDER BY f.id = @fileId DESC, f.upload_date DESC"
                        : "ORDER BY f.upload_date DESC";
                    break;
            }
            if (!string.IsNullOrWhiteSpace(search))
            {
                orderBy = @"ORDER BY f.given_file_name DESC, f.file_name DESC, f.description DESC, f.upload_date DESC";
            }
            else
            {
                if (string.IsNullOrWhiteSpace(orderBy) && isRomSearch)
                {
                    orderBy = "ORDER BY f.last_access DESC";
                }
                else if (string.IsNullOrWhiteSpace(orderBy))
                {
                    orderBy = "ORDER BY f.upload_date DESC";
                }
            }

            return orderBy;
        }

        [HttpPost("/File/GetFavouritedBy", Name = "GetFavouritedBy")]
        public async Task<IActionResult> GetFavouritedBy([FromBody] int fileId)
        {
            try
            {
                using var connection = new MySqlConnection(_connectionString);
                await connection.OpenAsync();
                var cmd = new MySqlCommand(@"SELECT ff.user_id FROM file_favourites ff WHERE ff.file_id = @fileId", connection);
                cmd.Parameters.AddWithValue("@fileId", fileId);
                var list = new List<object>();
                using var reader = await cmd.ExecuteReaderAsync();
                var userIds = new List<int>();
                while (await reader.ReadAsync())
                {
                    var uid = reader.IsDBNull("user_id") ? 0 : reader.GetInt32("user_id");
                    if (uid > 0) userIds.Add(uid);
                }
                reader.Close();

                foreach (var uid in userIds)
                {
                    list.Add(uid);
                }
                return Ok(list);
            }
            catch (Exception ex)
            {
                _ = _log.Db($"error:{ex}", null, "FILE", true);
                return StatusCode(500, ex.Message);
            }
        }

        private async Task GetFileComments(
            List<FileEntry> fileEntries,
            MySqlConnection connection,
            List<int> fileIds,
            List<int> commentIds,
            List<string> fileIdsParameters)
        {
            if (!fileIdsParameters.Any())
                return;

            var commentsCommand = new MySqlCommand($@"
        WITH RECURSIVE comment_tree (id) AS (
            SELECT id
            FROM maxhanna.comments
            WHERE file_id IN ({string.Join(", ", fileIdsParameters)})
            UNION ALL
            SELECT c.id
            FROM maxhanna.comments c
            JOIN comment_tree ct ON c.comment_id = ct.id
        )
        SELECT 
            fc.id AS commentId,
            fc.file_id AS commentFileId,
            fc.user_id AS commentUserId,
            fc.date AS commentDate,
            fc.city AS commentCity,
            fc.country AS commentCountry,
            fc.ip AS commentIp,
            fc.comment_id AS comment_parent_id,
            fc.comment AS commentText,

            cf.file_id AS commentFileEntryId,
            cf2.file_name AS commentFileEntryName,
            cf2.given_file_name AS commentFileEntryGivenFileName,
            cf2.description AS commentFileEntryDescription,
            cf2.folder_path AS commentFileEntryFolderPath,
            cf2.is_public AS commentFileEntryIsPublic,
            cf2.is_folder AS commentFileEntryIsFolder,
            cf2.user_id AS commentFileEntryUserId,
            cfu2.username AS commentFileEntryUserName,
            cf2.file_type AS commentFileEntryType,
            cf2.file_size AS commentFileEntrySize,
            cf2.upload_date AS commentFileEntryDate,
            cf2.last_updated AS commentFileEntryLastUpdated,
            cf2.last_updated_by_user_id AS commentFileEntryLastUpdatedByUserId,
            cf2.width AS commentFileEntryWidth,
            cf2.height AS commentFileEntryHeight,
            cf2.duration AS commentFileEntryDuration,
            cf2.last_access AS commentFileEntryLastAccess,
            cf2.access_count AS commentFileEntryAccessCount,

            (SELECT COUNT(*) FROM file_favourites ff WHERE ff.file_id = cf2.id) AS commentFileEntryFavouriteCount,
            CAST(0 AS SIGNED) AS commentFileEntryIsFavourited

        FROM maxhanna.comments fc
        LEFT JOIN maxhanna.comment_files cf ON fc.id = cf.comment_id
        LEFT JOIN maxhanna.file_uploads cf2 ON cf.file_id = cf2.id
        LEFT JOIN maxhanna.users cfu2 ON cfu2.id = cf2.user_id

        WHERE fc.id IN (SELECT id FROM comment_tree);", connection);

            for (int i = 0; i < fileIds.Count; i++)
            {
                commentsCommand.Parameters.AddWithValue($"@fileId{i}", fileIds[i]);
            }

            var rawRows = new List<Dictionary<string, object?>>();
            var userIdsNeeded = new HashSet<int>();
            using var reader = await commentsCommand.ExecuteReaderAsync();

            while (await reader.ReadAsync())
            {
                var row = new Dictionary<string, object?>();
                for (int i = 0; i < reader.FieldCount; i++)
                {
                    row[reader.GetName(i)] = reader.IsDBNull(i) ? null : reader.GetValue(i);
                }
                rawRows.Add(row);

                var uid = reader.IsDBNull(reader.GetOrdinal("commentUserId")) ? 0 : reader.GetInt32("commentUserId");
                if (uid > 0) userIdsNeeded.Add(uid);
            }
            reader.Close();

            var commentUsers = new Dictionary<int, User>();
            if (userIdsNeeded.Count > 0)
            {
                var idList = string.Join(",", userIdsNeeded);
                using var userCmd = new MySqlCommand($"SELECT id, username FROM maxhanna.users WHERE id IN ({idList})", connection);
                using var userRdr = await userCmd.ExecuteReaderAsync();
                while (await userRdr.ReadAsync())
                {
                    var uid = userRdr.GetInt32(0);
                    commentUsers[uid] = new User(uid, userRdr.IsDBNull(1) ? "Anonymous" : userRdr.GetString(1));
                }
            }
            foreach (var uid in userIdsNeeded)
            {
                if (!commentUsers.ContainsKey(uid))
                {
                    commentUsers[uid] = new User(uid);
                }
            }

            Dictionary<int, FileComment> allCommentsById = new();
            List<(FileComment comment, int parentId)> childComments = new();

            foreach (var row in rawRows)
            {
                var commentId = row["commentId"] as int? ?? 0;
                if (commentId == 0) continue;
                var fileIdValue = row["commentFileId"] as int? ?? 0;
                var commentCity = row["commentCity"] as string;
                var commentCountry = row["commentCountry"] as string;
                var commentIp = row["commentIp"] as string;
                int? commentParentId = row["comment_parent_id"] as int?;

                FileComment? comment;
                if (!allCommentsById.TryGetValue(commentId, out comment))
                {
                    var uid = row["commentUserId"] as int? ?? 0;
                    comment = new FileComment
                    {
                        Id = commentId,
                        FileId = fileIdValue,
                        CommentId = commentParentId,
                        User = commentUsers.TryGetValue(uid, out var commentUser) ? commentUser : new User(uid),
                        CommentText = row["commentText"] as string ?? "",
                        Date = row["commentDate"] is DateTime dt ? dt : DateTime.MinValue,
                        City = commentCity,
                        Country = commentCountry,
                        Ip = commentIp
                    };

                    allCommentsById[comment.Id] = comment;
                    commentIds.Add(commentId);

                    if (commentParentId.HasValue)
                    {
                        childComments.Add((comment, commentParentId.Value));
                    }

                    var fileEntryMatch = fileEntries.FirstOrDefault(f => f.Id == fileIdValue);
                    if (fileEntryMatch != null && !commentParentId.HasValue)
                    {
                        fileEntryMatch.FileComments ??= new List<FileComment>();
                        fileEntryMatch.FileComments!.Add(comment);
                    }
                }

                var fileEntryId = row["commentFileEntryId"] as int?;

                if (fileEntryId.HasValue && comment != null)
                {
                    var attachedFile = new FileEntry
                    {
                        Id = fileEntryId.Value,
                        FileName = row["commentFileEntryName"] as string,
                        GivenFileName = row["commentFileEntryGivenFileName"] as string ?? row["commentFileEntryName"] as string,
                        Description = row["commentFileEntryDescription"] as string,
                        Directory = row["commentFileEntryFolderPath"] as string,
                        Visibility = (row["commentFileEntryIsPublic"] as bool? ?? true) ? "Public" : "Private",
                        IsFolder = row["commentFileEntryIsFolder"] as bool? ?? false,
                        User = new User(
                        row["commentFileEntryUserId"] as int? ?? 0,
                        row["commentFileEntryUserName"] as string ?? ""
                      ),
                        Date = row["commentFileEntryDate"] as DateTime? ?? DateTime.Now,
                        LastUpdated = row["commentFileEntryLastUpdated"] as DateTime?,
                        LastUpdatedUserId = row["commentFileEntryLastUpdatedByUserId"] as int? ?? 0,
                        FileType = row["commentFileEntryType"] as string,
                        FileSize = row["commentFileEntrySize"] as int? ?? 0,
                        Width = row["commentFileEntryWidth"] as int?,
                        Height = row["commentFileEntryHeight"] as int?,
                        Duration = row["commentFileEntryDuration"] as int?,
                        LastAccess = row["commentFileEntryLastAccess"] as DateTime?,
                        AccessCount = row["commentFileEntryAccessCount"] as int? ?? 0,
                        FavouriteCount = row["commentFileEntryFavouriteCount"] as int? ?? 0,
                        IsFavourited = row["commentFileEntryIsFavourited"] as bool? ?? false,
                    };

                    comment.CommentFiles ??= new List<FileEntry>();
                    comment.CommentFiles.Add(attachedFile);
                }
            }

            foreach (var (comment, parentId) in childComments)
            {
                if (allCommentsById.TryGetValue(parentId, out var parent))
                {
                    parent.Comments ??= new List<FileComment>();
                    if (!parent.Comments.Any(c => c.Id == comment.Id))
                    {
                        parent.Comments.Add(comment);
                    }
                }
            }
        }

        private static void GetFileTopics(List<FileEntry> fileEntries, MySqlConnection connection, List<int> fileIds)
        {
            var topicsCommand = new MySqlCommand();
            topicsCommand.Connection = connection;

            string whereClause = string.Empty;

            if (fileIds.Count > 0)
            {
                var parameterNames = new List<string>();
                for (int i = 0; i < fileIds.Count; i++)
                {
                    string paramName = $"@fileId{i}";
                    parameterNames.Add(paramName);
                    topicsCommand.Parameters.AddWithValue(paramName, fileIds[i]);
                }

                whereClause = "AND ft.file_id IN (" + string.Join(", ", parameterNames) + ")";
            }

            topicsCommand.CommandText = $@"
				SELECT
					ft.file_id,
					ft.topic_id,
					t.topic 
				FROM
					maxhanna.file_topics ft
				LEFT JOIN topics t ON t.id = ft.topic_id 
				WHERE 1=1
				{whereClause};";

            using (var reader = topicsCommand.ExecuteReader())
            {
                while (reader.Read())
                {
                    int fileIdV = reader.GetInt32("file_id");
                    int topicIdV = reader.GetInt32("topic_id");
                    string topicTextV = reader.GetString("topic");

                    var fileEntry = fileEntries.FirstOrDefault(f => f.Id == fileIdV);
                    if (fileEntry != null)
                    {
                        fileEntry.Topics ??= new List<Topic>();
                        fileEntry.Topics.Add(new Topic(topicIdV, topicTextV));
                    }
                }
            }
        }

        private async Task GetFileReactions(List<FileEntry> fileEntries, MySqlConnection connection, List<int> fileIds, List<int> commentIds, List<string> fileIdsParameters, List<string> commentIdsParameters)
        {
            var reactionsCommand = new MySqlCommand($@"
                SELECT
                  r.id AS reaction_id,
                  r.file_id AS reactionFileId,
                  r.comment_id AS reactionCommentId,
                  r.type AS reaction_type,
                  r.user_id AS reaction_user_id,
                  r.timestamp as reaction_date
                FROM maxhanna.reactions r
                WHERE 1=1
                {(fileIds.Count > 0 ? "AND r.file_id IN (" + string.Join(", ", fileIdsParameters) + ')' : string.Empty)} 
                {(commentIds.Count > 0 ? " OR r.comment_id IN (" + string.Join(", ", commentIdsParameters) + ')' : string.Empty)};"
            , connection);

            for (int i = 0; i < commentIds.Count; i++)
            {
                reactionsCommand.Parameters.AddWithValue($"@commentId{i}", commentIds[i]);
            }
            for (int i = 0; i < fileIds.Count; i++)
            {
                reactionsCommand.Parameters.AddWithValue($"@fileId{i}", fileIds[i]);
            }
            var rawReactions = new List<(int id, int fileId, int commentId, int userId, string type, DateTime timestamp)>();
            var userIds = new HashSet<int>();
            using (var reader = await reactionsCommand.ExecuteReaderAsync())
            {
                while (await reader.ReadAsync())
                {
                    var id = reader.GetInt32("reaction_id");
                    var fileIdValue = reader.IsDBNull(reader.GetOrdinal("reactionFileId")) ? 0 : reader.GetInt32("reactionFileId");
                    var commentIdValue = reader.IsDBNull(reader.GetOrdinal("reactionCommentId")) ? 0 : reader.GetInt32("reactionCommentId");
                    var uid = reader.GetInt32("reaction_user_id");
                    rawReactions.Add((id, fileIdValue, commentIdValue, uid, reader.GetString("reaction_type"), reader.GetDateTime("reaction_date")));
                    userIds.Add(uid);
                }
            }

            var reactionUsers = new Dictionary<int, User>();
            foreach (var uid in userIds)
            {
                reactionUsers[uid] = new User(uid);
            }

            foreach (var (id, fileIdValue, commentIdValue, uid, type, timestamp) in rawReactions)
            {
                var reaction = new Reaction
                {
                    Id = id,
                    FileId = fileIdValue != 0 ? fileIdValue : null,
                    CommentId = commentIdValue != 0 ? commentIdValue : null,
                    Type = type,
                    Timestamp = timestamp,
                    User = reactionUsers[uid] ?? new User() { Id = uid }
                };

                var fileEntry = fileEntries.FirstOrDefault(f => f.Id == fileIdValue);
                if (fileEntry != null && commentIdValue == 0)
                {
                    fileEntry.Reactions ??= new List<Reaction>();
                    fileEntry.Reactions.Add(reaction);
                }

                var commentEntry = FindCommentInFileEntries(fileEntries, commentIdValue);
                if (commentEntry != null)
                {
                    commentEntry.Reactions ??= new List<Reaction>();
                    commentEntry.Reactions.Add(reaction);
                }
            }
        }

        // Poll attachment for file comments (adapted from SocialController.FetchAndAttachPollVotesAsync)
        private async Task FetchAndAttachPollVotesToFileComments(List<FileEntry> fileEntries)
        {
            try
            {
                // Flatten all comments across all file entries
                IEnumerable<FileComment> FlattenComments(IEnumerable<FileComment> roots)
                {
                    foreach (var c in roots)
                    {
                        yield return c;
                        if (c.Comments != null && c.Comments.Count > 0)
                        {
                            foreach (var nested in FlattenComments(c.Comments)) yield return nested;
                        }
                    }
                }

                var allComments = fileEntries
                  .Where(f => f.FileComments != null && f.FileComments.Count > 0)
                  .SelectMany(f => FlattenComments(f.FileComments!))
                  .ToList();

                if (allComments.Count == 0) return;

                // Build component IDs for comments (commentText{commentId})
                var componentIds = allComments.Select(c => $"commentText{c.Id}").Distinct().ToList();
                if (componentIds.Count == 0) return;

                // Prepare SQL with dynamic parameters
                var parameterPlaceholders = componentIds.Select((_, i) => $"@compId{i}");
                string pollSql = $@"SELECT 
					pv.id, pv.user_id, pv.component_id, pv.value, pv.timestamp,
					u.username,
					udpfu.folder_path AS display_picture_folder,
					udpfu.file_name AS display_picture_filename
				FROM poll_votes pv
				JOIN users u ON pv.user_id = u.id
				LEFT JOIN user_display_pictures udp ON udp.user_id = u.id
				LEFT JOIN file_uploads udpfu ON udp.file_id = udpfu.id
				WHERE pv.component_id IN ({string.Join(",", parameterPlaceholders)})
				ORDER BY pv.timestamp DESC;";

                var pollData = new Dictionary<string, List<PollVote>>(StringComparer.OrdinalIgnoreCase);

                using (var conn = new MySqlConnector.MySqlConnection(_connectionString))
                {
                    await conn.OpenAsync();
                    using (var cmd = new MySqlConnector.MySqlCommand(pollSql, conn))
                    {
                        for (int i = 0; i < componentIds.Count; i++)
                        {
                            cmd.Parameters.AddWithValue($"@compId{i}", componentIds[i]);
                        }
                        using (var rdr = await cmd.ExecuteReaderAsync())
                        {
                            while (await rdr.ReadAsync())
                            {
                                string componentId = rdr.IsDBNull(rdr.GetOrdinal("component_id")) ? string.Empty : rdr.GetString("component_id");
                                if (string.IsNullOrEmpty(componentId)) continue;
                                if (!pollData.ContainsKey(componentId)) pollData[componentId] = new List<PollVote>();
                                var vote = new PollVote
                                {
                                    Id = rdr.IsDBNull(rdr.GetOrdinal("id")) ? 0 : rdr.GetInt32("id"),
                                    UserId = rdr.IsDBNull(rdr.GetOrdinal("user_id")) ? 0 : rdr.GetInt32("user_id"),
                                    ComponentId = componentId,
                                    Value = rdr.IsDBNull(rdr.GetOrdinal("value")) ? string.Empty : rdr.GetString("value"),
                                    Timestamp = rdr.IsDBNull(rdr.GetOrdinal("timestamp")) ? DateTime.MinValue : rdr.GetDateTime("timestamp"),
                                    Username = rdr.IsDBNull(rdr.GetOrdinal("username")) ? string.Empty : rdr.GetString("username"),
                                    DisplayPicture = (rdr.IsDBNull(rdr.GetOrdinal("display_picture_folder")) || rdr.IsDBNull(rdr.GetOrdinal("display_picture_filename")))
                                    ? null
                                    : $"/assets/Uploads/{rdr.GetString("display_picture_folder")}{rdr.GetString("display_picture_filename")}"
                                };
                                pollData[componentId].Add(vote);
                            }
                        }
                    }
                }

                // Even if there are no votes yet, still attempt to parse poll markup so client can render poll questions/options.
                foreach (var comment in allComments)
                {
                    try
                    {
                        string decrypted = _log.DecryptContent(comment.CommentText ?? string.Empty, ((comment.User?.Id ?? 0) + ""));
                        string question = ExtractPollQuestion(decrypted);
                        var options = ExtractPollOptions(decrypted);
                        string componentId = $"commentText{comment.Id}";

                        // If we have options but no explicit 'Question:' line, derive a question from first non-option line inside the block.
                        if (string.IsNullOrEmpty(question) && options.Any())
                        {
                            var derived = DeriveQuestionFallback(decrypted);
                            if (!string.IsNullOrWhiteSpace(derived)) question = derived;
                        }

                        if (options.Any())
                        {
                            if (string.IsNullOrWhiteSpace(question))
                            {
                                // Provide a default label but still preserve all options
                                question = "Poll";
                            }
                            pollData.TryGetValue(componentId, out var votesForComponent);
                            votesForComponent ??= new List<PollVote>();
                            var poll = new Poll
                            {
                                ComponentId = componentId,
                                Question = question,
                                Options = options,
                                UserVotes = votesForComponent,
                                TotalVotes = votesForComponent.Count,
                                CreatedAt = comment.Date
                            };
                            // Normalize and aggregate votes by cleaned token
                            var voteCounts = poll.UserVotes
                              .GroupBy(v => NormalizePollToken(v.Value))
                              .ToDictionary(g => g.Key, g => g.Count());
                            foreach (var opt in poll.Options)
                            {
                                var key = NormalizePollToken(opt.Text);
                                int vc = voteCounts.TryGetValue(key, out var c) ? c : 0;
                                opt.Text = key; // store cleaned text for consistent client display
                                opt.VoteCount = vc;
                                opt.Percentage = poll.TotalVotes > 0 ? (int)Math.Round((double)vc / poll.TotalVotes * 100) : 0;
                            }
                            comment.Polls ??= new List<Poll>();
                            comment.Polls.Add(poll);
                        }
                        else if (!options.Any() && pollData.TryGetValue(componentId, out var recordedVotes) && recordedVotes.Count > 0)
                        {
                            // Synthesize poll from votes when no markup present
                            var optionGroups = recordedVotes
                              .GroupBy(v => NormalizePollToken(v.Value))
                              .Select(g => new PollOption { Id = g.Key, Text = g.Key, VoteCount = g.Count() })
                              .ToList();
                            int total = recordedVotes.Count;
                            foreach (var o in optionGroups)
                                o.Percentage = total > 0 ? (int)Math.Round((double)o.VoteCount / total * 100) : 0;
                            var synthesized = new Poll
                            {
                                ComponentId = componentId,
                                Question = string.IsNullOrEmpty(question) ? "Poll" : question, // keep derived question if we found one
                                Options = optionGroups,
                                UserVotes = recordedVotes,
                                TotalVotes = total,
                                CreatedAt = comment.Date
                            };
                            comment.Polls ??= new List<Poll>();
                            comment.Polls.Add(synthesized);
                        }
                    }
                    catch (Exception innerEx)
                    {
                        _ = _log.Db($"Error processing file comment {comment.Id}: {innerEx.Message}", null, "FILE", true);
                        continue;
                    }
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error in FetchAndAttachPollVotesToFileComments: {ex.Message}\nStack: {ex.StackTrace}", null, "FILE", true);
            }
        }

        // Reuse SocialController poll parsing helpers (duplicated for isolation)
        private string ExtractPollQuestion(string text)
        {
            if (string.IsNullOrEmpty(text) || !text.Contains("[Poll]") || !text.Contains("[/Poll]")) return string.Empty;
            try
            {
                int startIndex = text.IndexOf("[Poll]") + 6;
                int endIndex = text.IndexOf("[/Poll]");
                if (endIndex < startIndex) return string.Empty;
                string pollContent = text.Substring(startIndex, endIndex - startIndex).Trim();
                var lines = pollContent.Split(new[] { '\n' }, StringSplitOptions.RemoveEmptyEntries);
                foreach (var line in lines)
                {
                    if (line.Trim().StartsWith("Question:", StringComparison.OrdinalIgnoreCase))
                    {
                        return line.Substring("Question:".Length).Trim();
                    }
                }
                return string.Empty;
            }
            catch { return string.Empty; }
        }

        private List<PollOption> ExtractPollOptions(string text)
        {
            var options = new List<PollOption>();
            if (string.IsNullOrEmpty(text) || !text.Contains("[Poll]") || !text.Contains("[/Poll]")) return options;
            try
            {
                int startIndex = text.IndexOf("[Poll]") + 6;
                int endIndex = text.IndexOf("[/Poll]");
                if (endIndex < startIndex) return options;
                string pollContent = text.Substring(startIndex, endIndex - startIndex).Trim();
                // Normalize CRLF and split
                pollContent = pollContent.Replace("\r\n", "\n").Replace("\r", "\n");
                var rawLines = pollContent.Split('\n');
                bool hasExplicitQuestion = rawLines.Any(l => l.Trim().StartsWith("Question:", StringComparison.OrdinalIgnoreCase));
                string? derivedQuestionLine = null;
                if (!hasExplicitQuestion)
                {
                    // Use same heuristic as DeriveQuestionFallback to avoid counting the first non-option line as an option
                    foreach (var rl in rawLines)
                    {
                        var t = rl.Trim();
                        if (string.IsNullOrEmpty(t)) continue;
                        if (t.StartsWith("Option:", StringComparison.OrdinalIgnoreCase)) continue;
                        derivedQuestionLine = t;
                        break;
                    }
                }
                var dedupe = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var rl in rawLines)
                {
                    var line = rl.Trim();
                    if (string.IsNullOrEmpty(line)) continue;
                    if (line.Equals(derivedQuestionLine, StringComparison.OrdinalIgnoreCase)) continue; // skip derived question
                    if (line.StartsWith("Question:", StringComparison.OrdinalIgnoreCase)) continue; // skip explicit question directive
                    string optionText;
                    if (line.StartsWith("Option:", StringComparison.OrdinalIgnoreCase))
                    {
                        optionText = line.Substring("Option:".Length).Trim();
                        if (string.IsNullOrEmpty(optionText)) continue;
                    }
                    else
                    {
                        // Treat any remaining non-question, non-empty line as an option
                        optionText = line;
                    }
                    if (!dedupe.Add(optionText)) continue;
                    options.Add(new PollOption { Id = optionText, Text = optionText });
                }
                return options;
            }
            catch { return options; }
        }

        private string DeriveQuestionFallback(string text)
        {
            if (string.IsNullOrEmpty(text) || !text.Contains("[Poll]") || !text.Contains("[/Poll]")) return string.Empty;
            try
            {
                int startIndex = text.IndexOf("[Poll]") + 6;
                int endIndex = text.IndexOf("[/Poll]");
                if (endIndex < startIndex) return string.Empty;
                string pollContent = text.Substring(startIndex, endIndex - startIndex).Trim();
                var lines = pollContent.Split('\n');
                foreach (var raw in lines)
                {
                    var line = raw.Trim();
                    if (string.IsNullOrEmpty(line)) continue;
                    if (line.StartsWith("Option:", StringComparison.OrdinalIgnoreCase)) continue;
                    if (line.StartsWith("Question:", StringComparison.OrdinalIgnoreCase)) continue; // already handled elsewhere
                                                                                                    // Use this as a derived question.
                    return line.Length > 140 ? line.Substring(0, 140).Trim() : line;
                }
            }
            catch { }
            return string.Empty;
        }

        private static string NormalizePollToken(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return string.Empty;
            var cleaned = raw.Trim();
            cleaned = Regex.Replace(cleaned, @"^Option\s+\d+\s*:\s*", string.Empty, RegexOptions.IgnoreCase);
            cleaned = Regex.Replace(cleaned, @"^Option\s*:\s*", string.Empty, RegexOptions.IgnoreCase);
            cleaned = Regex.Replace(cleaned, @"^\d+\s*([).:-])\s*", string.Empty); // numeric bullet variants
            return cleaned.Trim();
        }


        private async Task<bool> GetNsfwForUser(User? user)
        {
            bool nsfwEnabled = false;
            if (user?.Id != null)
            {
                string nsfwSql = @"SELECT nsfw_enabled FROM user_settings WHERE user_id = @userId;";
                using (var conn = new MySqlConnection(_connectionString))
                {
                    await conn.OpenAsync();
                    using (var cmd = new MySqlCommand(nsfwSql, conn))
                    {
                        cmd.Parameters.AddWithValue("@userId", user.Id);
                        var result = await cmd.ExecuteScalarAsync();

                        if (result != null && result != DBNull.Value)
                        {
                            nsfwEnabled = Convert.ToBoolean(result);
                        }
                    }
                }
            }
            return nsfwEnabled;
        }

        private async Task<(string, List<MySqlParameter>)> GetWhereCondition(string? search, User? user, int? fileId = null, bool? precomputedNsfw = null, bool? forceSameDirectory = null, string? directory = null)
        {
            string where = "";
            var parameters = new List<MySqlParameter>();

            if (forceSameDirectory == true && !string.IsNullOrEmpty(directory))
            {
                where += " AND f.folder_path = @Directory";
                parameters.Add(new MySqlParameter("@Directory", directory));
            }

            bool showNsfw = precomputedNsfw ?? await GetNsfwForUser(user);
            if (!fileId.HasValue && !showNsfw)
            {
                where += @"
            AND NOT EXISTS (
                SELECT 1 FROM maxhanna.file_topics ft
                JOIN maxhanna.topics t ON t.id = ft.topic_id
                WHERE t.topic = 'NSFW' AND ft.file_id = f.id
            )";
            }

            if (user != null)
            {
                where += $@"
            AND NOT EXISTS (
                SELECT 1 FROM user_blocks ub
                WHERE (ub.user_id = {user.Id} AND ub.blocked_user_id = f.user_id)
                OR    (ub.user_id = f.user_id AND ub.blocked_user_id = {user.Id})
            )";
            }

            if (string.IsNullOrWhiteSpace(search))
                return (where, parameters);

            parameters.Add(new MySqlParameter("@search", search.ToLower()));

            where += $@"
        AND (
          MATCH(f.file_name, f.description, f.given_file_name) 
          AGAINST (@search IN NATURAL LANGUAGE MODE)
          OR f.id IN (
            SELECT ft.file_id FROM maxhanna.file_topics ft
            JOIN maxhanna.topics t ON ft.topic_id = t.id
            WHERE MATCH(t.topic) AGAINST (@search IN NATURAL LANGUAGE MODE)
          )
        )";

            string s = search.ToLower();
            if (s.Contains("sega"))
                where += " AND f.file_name LIKE '%.md'";
            else if (s.Contains("nintendo"))
                where += " AND f.file_name LIKE '%.nes'";
            else if (s.Contains("gameboy"))
                where += " AND (f.file_name LIKE '%.gbc' OR f.file_name LIKE '%.gba')";
            return (where, parameters);
        }


        [HttpPost("/File/UpdateFileData", Name = "UpdateFileData")]
        public async Task<IActionResult> UpdateFileData([FromBody] FileDataRequest request)
        {
            int? callerId = await GetAuthenticatedUserIdAsync();
            if (callerId is null) return AccessDenied();
            if (request?.FileData?.FileId is not int requestedFileId || requestedFileId <= 0)
                return BadRequest("A file id is required.");

            var ownership = await GetFileOwnershipAsync(_connectionString, requestedFileId);
            if (!ownership.Found) return NotFound("File not found.");
            if (!CanAccessOwnedFile(callerId.Value, ownership)) return FileForbidden();

            try
            {
                using (var connection = new MySqlConnection(_connectionString))
                {
                    await connection.OpenAsync();

                    var command = new MySqlCommand($@"
                        UPDATE file_uploads
                        SET given_file_name = @given_file_name,
                            description = @description,
                            last_updated_by_user_id = @last_updated_by_user_id,
                            last_updated = UTC_TIMESTAMP()
                        WHERE id = @file_id AND user_id = @caller_id"
                    , connection);
                    command.Parameters.AddWithValue("@given_file_name", string.IsNullOrWhiteSpace(request.FileData.GivenFileName) ? (object)DBNull.Value : request.FileData.GivenFileName);
                    command.Parameters.AddWithValue("@last_updated_by_user_id", callerId.Value);
                    command.Parameters.AddWithValue("@file_id", requestedFileId);
                    command.Parameters.AddWithValue("@caller_id", callerId.Value);
                    command.Parameters.AddWithValue("@description", string.IsNullOrWhiteSpace(request.FileData.Description) ? (object)DBNull.Value : request.FileData.Description);

                    await command.ExecuteNonQueryAsync();
                }

                await SyncFileSitemapAsync(requestedFileId);
                return Ok("Filedata added successfully.");
            }
            catch (Exception ex)
            {
                _ = _log.Db("An error occurred while updating the Filedata. " + ex.Message, callerId.Value, "FILE", true);
                return StatusCode(500, "An error occurred while updating the Filedata.");
            }
        }


        [HttpPost("/File/Rename", Name = "RenameFile")]
        public async Task<IActionResult> RenameFile(
            [FromBody] RenameFileRequest request,
            [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
        {
            if (request == null || request.FileId <= 0)
                return BadRequest("A file or folder id is required.");

            if (!await _log.ValidateUserLoggedIn(request.UserId, encryptedUserIdHeader ?? ""))
                return StatusCode(500, "Access Denied.");

            var newName = (request.NewName ?? "").Trim();
            if (string.IsNullOrWhiteSpace(newName) || newName is "." or ".." ||
                newName.IndexOfAny(new[] { '/', '\\' }) >= 0 ||
                newName.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || newName.Length > 180)
                return BadRequest("Invalid file or folder name.");

            string? folderPath = null;
            string? oldName = null;
            var isFolder = false;
            var ownerId = 0;

            try
            {
                using var conn = new MySqlConnection(_connectionString);
                await conn.OpenAsync();

                using (var select = new MySqlCommand(@"
                    SELECT user_id, folder_path, file_name, is_folder
                    FROM maxhanna.file_uploads
                    WHERE id = @id LIMIT 1", conn))
                {
                    select.Parameters.AddWithValue("@id", request.FileId);
                    using var reader = await select.ExecuteReaderAsync();
                    if (!await reader.ReadAsync()) return NotFound("File or folder not found.");
                    ownerId = reader.IsDBNull("user_id") ? 0 : reader.GetInt32("user_id");
                    folderPath = reader.IsDBNull("folder_path") ? null : reader.GetString("folder_path");
                    oldName = reader.IsDBNull("file_name") ? null : reader.GetString("file_name");
                    isFolder = !reader.IsDBNull("is_folder") && reader.GetBoolean("is_folder");
                }

                // Rename is deliberately owner-only. Unlike the general file UI,
                // administrators do not get a bypass here: a folder's owner must
                // be the account making the request.
                if (ownerId != request.UserId)
                    return StatusCode(403, "Only the owner can rename this item.");
                if (string.IsNullOrWhiteSpace(folderPath) || string.IsNullOrWhiteSpace(oldName))
                    return BadRequest("The item has no valid parent path.");
                if (string.Equals(oldName, newName, StringComparison.Ordinal))
                    return Ok("No rename was needed.");

                var parentPath = ResolveStoredUploadPath(folderPath);
                var oldPath = Path.GetFullPath(Path.Combine(parentPath, oldName));
                var newPath = Path.GetFullPath(Path.Combine(parentPath, newName));
                if (!IsWithinUploadRoot(oldPath) || !IsWithinUploadRoot(newPath))
                    return BadRequest("The item must remain inside the upload directory.");
                if (isFolder ? !Directory.Exists(oldPath) : !System.IO.File.Exists(oldPath))
                    return NotFound("The item does not exist on disk.");
                if (System.IO.File.Exists(newPath) || Directory.Exists(newPath))
                    return Conflict("A file or folder with that name already exists.");

                if (isFolder)
                {
                    Directory.Move(oldPath, newPath);
                    try
                    {
                        var oldPrefix = oldPath.Replace("\\", "/").TrimEnd('/') + "/";
                        var newPrefix = newPath.Replace("\\", "/").TrimEnd('/') + "/";
                        var updates = new List<(int Id, string Path)>();

                        using (var descendants = new MySqlCommand(@"
                            SELECT id, folder_path
                            FROM maxhanna.file_uploads
                            WHERE REPLACE(folder_path, '\\\\', '/') LIKE @prefix", conn))
                        {
                            descendants.Parameters.AddWithValue("@prefix", oldPrefix + "%");
                            using var reader = await descendants.ExecuteReaderAsync();
                            while (await reader.ReadAsync())
                            {
                                var path = reader.IsDBNull("folder_path") ? "" : reader.GetString("folder_path");
                                var normalized = path.Replace("\\", "/");
                                if (normalized.StartsWith(oldPrefix, StringComparison.OrdinalIgnoreCase))
                                    updates.Add((reader.GetInt32("id"), newPrefix + normalized[oldPrefix.Length..]));
                            }
                        }

                        await using var tx = await conn.BeginTransactionAsync();
                        foreach (var update in updates)
                        {
                            using var updateCommand = new MySqlCommand(
                                "UPDATE maxhanna.file_uploads SET folder_path = @path WHERE id = @id",
                                conn, tx);
                            updateCommand.Parameters.AddWithValue("@path", update.Path);
                            updateCommand.Parameters.AddWithValue("@id", update.Id);
                            await updateCommand.ExecuteNonQueryAsync();
                        }

                        using (var updateSelf = new MySqlCommand(@"
                            UPDATE maxhanna.file_uploads
                            SET file_name = @name, given_file_name = @name, last_updated = UTC_TIMESTAMP(), last_updated_by_user_id = @user
                            WHERE id = @id", conn, tx))
                        {
                            updateSelf.Parameters.AddWithValue("@name", newName);
                            updateSelf.Parameters.AddWithValue("@user", request.UserId);
                            updateSelf.Parameters.AddWithValue("@id", request.FileId);
                            await updateSelf.ExecuteNonQueryAsync();
                        }
                        await tx.CommitAsync();
                    }
                    catch
                    {
                        try { Directory.Move(newPath, oldPath); } catch { }
                        throw;
                    }
                }
                else
                {
                    System.IO.File.Move(oldPath, newPath);
                    try
                    {
                        using var update = new MySqlCommand(@"
                            UPDATE maxhanna.file_uploads
                            SET file_name = @name, last_updated = UTC_TIMESTAMP(), last_updated_by_user_id = @user
                            WHERE id = @id", conn);
                        update.Parameters.AddWithValue("@name", newName);
                        update.Parameters.AddWithValue("@user", request.UserId);
                        update.Parameters.AddWithValue("@id", request.FileId);
                        await update.ExecuteNonQueryAsync();
                    }
                    catch
                    {
                        try { System.IO.File.Move(newPath, oldPath); } catch { }
                        throw;
                    }
                }

                return Ok(isFolder ? "Folder renamed successfully." : "File renamed successfully.");
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Rename failed for file id {request.FileId}: {ex.Message}", request.UserId, "FILE", true);
                return StatusCode(500, "An error occurred while renaming the item.");
            }
        }

        private string ResolveStoredUploadPath(string storedPath)
        {
            var normalized = (storedPath ?? "").Replace("\\", "/");
            var rooted = normalized.Contains(":/") || normalized.StartsWith("/");
            var combined = rooted ? normalized : Path.Combine(_baseTarget, normalized.TrimStart('/'));
            return Path.GetFullPath(combined);
        }

        private bool IsWithinUploadRoot(string path)
        {
            var root = Path.GetFullPath(_baseTarget).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            var full = Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            return full.Equals(root, StringComparison.OrdinalIgnoreCase) ||
                   full.StartsWith(root + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase) ||
                   full.StartsWith(root + Path.AltDirectorySeparatorChar, StringComparison.OrdinalIgnoreCase);
        }

        [HttpPost("/File/UpdateFileVisibility", Name = "UpdateFileVisibility")]
        public async Task<IActionResult> UpdateFileVisibility([FromBody] UpdateFileVisibilityRequest request)
        {
            int? callerId = await GetAuthenticatedUserIdAsync();
            if (callerId is null) return AccessDenied();
            if (request == null || request.FileId <= 0) return BadRequest("A file id is required.");

            var ownership = await GetFileOwnershipAsync(_connectionString, request.FileId);
            if (!ownership.Found) return NotFound("File not found.");
            if (!CanAccessOwnedFile(callerId.Value, ownership)) return FileForbidden();

            _ = _log.Db($"POST /File/UpdateFileVisibility (Updating visivility for file: {request.FileId}  user: {callerId.Value})", callerId.Value, "FILE", true);

            try
            {
                using (var connection = new MySqlConnection(_connectionString))
                {
                    await connection.OpenAsync();

                    var command = new MySqlCommand($@"
                        UPDATE file_uploads
                        SET is_public = @is_public,
                            last_updated_by_user_id = @last_updated_by_user_id,
                            last_updated = CURRENT_TIMESTAMP
                        WHERE id = @file_id AND user_id = @caller_id"
                    , connection);
                    command.Parameters.AddWithValue("@is_public", request.IsVisible);
                    command.Parameters.AddWithValue("@last_updated_by_user_id", callerId.Value);
                    command.Parameters.AddWithValue("@file_id", request.FileId);
                    command.Parameters.AddWithValue("@caller_id", callerId.Value);

                    await command.ExecuteNonQueryAsync();
                }

                await SyncFileSitemapAsync(request.FileId);
                return Ok("File visibility updated successfully.");
            }
            catch (Exception ex)
            {
                _ = _log.Db("An error occurred while updating the Filedata. " + ex.Message, callerId.Value, "FILE", true);
                return StatusCode(500, "An error occurred while updating the Filedata.");
            }
        }

        [HttpPost("/File/GetFile/{filePath}", Name = "GetFile")]
        public async Task<IActionResult> GetFile(string filePath, [FromBody] int? userId)
        {
            try
            {
                //Console.WriteLine($"Request received for file: {filePath} by user: {userId}");

                // Validate and process file path
                filePath = Path.Combine(_baseTarget, WebUtility.UrlDecode(filePath) ?? "");
                if (!ValidatePath(filePath))
                {
                    Console.WriteLine($"Invalid path: {filePath} (must be within {_baseTarget})");
                    return StatusCode(500, $"Must be within {_baseTarget}");
                }

                if (string.IsNullOrEmpty(filePath))
                {
                    Console.WriteLine("Empty file path received");
                    await _log.Db("File path is missing.", null, "FILE", true);
                    return BadRequest("File path is missing.");
                }

                if (!System.IO.File.Exists(filePath))
                {
                    Console.WriteLine($"File not found: {filePath}");
                    await _log.Db($"File not found at {filePath}", null, "FILE", true);
                    return NotFound();
                }

                // Database operations
                var relativePath = filePath.Replace(_baseTarget, "").TrimStart(Path.DirectorySeparatorChar);
                var fileName = Path.GetFileName(filePath);
                var folderPath = filePath.Replace(fileName, "");
                using (var connection = new MySqlConnection(_connectionString))
                {
                    await connection.OpenAsync();
                    Console.WriteLine("Database connection opened successfully");

                    using (var transaction = await connection.BeginTransactionAsync())
                    {
                        try
                        {
                            var updateCmd = new MySqlCommand(@"
									UPDATE file_uploads 
									SET last_access = UTC_TIMESTAMP(), 
										access_count = access_count + 1 
									WHERE file_name = @FileName 
									AND folder_path = @FolderPath",
                              connection, transaction);

                            updateCmd.Parameters.AddWithValue("@FileName", fileName);
                            updateCmd.Parameters.AddWithValue("@FolderPath", folderPath);

                            int rowsUpdated = await updateCmd.ExecuteNonQueryAsync();
                            Console.WriteLine($"Updated {rowsUpdated} rows in file_uploads");

                            if (rowsUpdated == 0)
                            {
                                Console.WriteLine("No records updated in file_uploads - file not registered?");
                            }

                            var insertCmd = new MySqlCommand(@"
                INSERT INTO file_access (file_id, user_id, last_access)
                SELECT id, @UserId, UTC_TIMESTAMP()
                FROM file_uploads 
                WHERE file_name = @FileName 
                AND folder_path = @FolderPath
                ON DUPLICATE KEY UPDATE 
                file_id = VALUES(file_id),
                last_access = VALUES(last_access),
                access_count = access_count + 1;",
                              connection, transaction);

                            insertCmd.Parameters.AddWithValue("@FileName", fileName);
                            insertCmd.Parameters.AddWithValue("@FolderPath", folderPath);
                            insertCmd.Parameters.AddWithValue("@UserId", userId ?? 0);

                            int rowsInserted = await insertCmd.ExecuteNonQueryAsync();

                            await transaction.CommitAsync();
                        }
                        catch (Exception dbEx)
                        {
                            await transaction.RollbackAsync();
                            await _log.Db($"Database error: {dbEx.Message}", null, "FILE", true);
                            return StatusCode(500, "Database error while accessing the file");
                        }
                    }
                }

                // Stream the file
                try
                {
                    if (!System.IO.File.Exists(filePath))
                    {
                        await _log.Db($"File not found at {filePath}", null, "FILE", true);
                        return NotFound();
                    }
                    var fileStream = new FileStream(filePath, FileMode.Open, FileAccess.Read, FileShare.Read, 4096, FileOptions.Asynchronous);
                    string contentType = GetContentType(Path.GetExtension(filePath));
                    return File(fileStream, contentType, Path.GetFileName(filePath));
                }
                catch (IOException ioEx)
                {
                    await _log.Db($"File streaming error: {ioEx.Message}", null, "FILE", true);
                    return StatusCode(500, "Error accessing the file");
                }
            }
            catch (Exception ex)
            {
                await _log.Db($"Global error: {ex.Message}", null, "FILE", true);
                return StatusCode(500, "An unexpected error occurred");
            }
        }

        [HttpPost("/File/GetFileById/{fileId}", Name = "GetFileById")]
        public async Task<IActionResult> GetFileById([FromBody] int? userId, int fileId)
        {
            try
            {
                if (fileId == 0)
                {
                    await _log.Db($"File id is missing.", userId, "FILE", true);
                    return BadRequest("File id is missing.");
                }

                using (var connection = new MySqlConnection(_connectionString))
                {
                    await connection.OpenAsync();

                    // Start transaction for atomic operations
                    using (var transaction = await connection.BeginTransactionAsync())
                    {
                        try
                        {
                            // First query: Update access stats and get file info
                            string sql = @"
								UPDATE maxhanna.file_uploads
								SET last_access = UTC_TIMESTAMP(), 
									access_count = access_count + 1
								WHERE id = @fileId LIMIT 1;

								SELECT file_name, folder_path
								FROM maxhanna.file_uploads
								WHERE id = @fileId LIMIT 1;";

                            var command = new MySqlCommand(sql, connection, transaction);
                            command.Parameters.AddWithValue("@fileId", fileId);

                            using (var reader = await command.ExecuteReaderAsync())
                            {
                                if (!await reader.ReadAsync())
                                {
                                    await _log.Db($"File with id {fileId} not found in database.", userId, "FILE", true);
                                    return NotFound();
                                }

                                string fileName = reader.GetString("file_name");
                                string folderPath = reader.GetString("folder_path");

                                // Fetching by id is a shared link: anyone — logged
                                // in or not — can download the file. No visibility
                                // check (anonymous callers pass userId 0/undefined).

                                // Close the first reader before executing next command
                                await reader.CloseAsync();

                                // Record user access if userId is provided 
                                var accessCommand = new MySqlCommand(@"
                  INSERT INTO maxhanna.file_access (file_id, user_id, last_access)
                  VALUES (@fileId, @userId, UTC_TIMESTAMP())
                  ON DUPLICATE KEY UPDATE 
                  file_id = @fileId, 
                  last_access = UTC_TIMESTAMP(), 
                  access_count = access_count + 1;",
                                  connection, transaction);

                                accessCommand.Parameters.AddWithValue("@fileId", fileId);
                                accessCommand.Parameters.AddWithValue("@userId", userId ?? 0);

                                await accessCommand.ExecuteNonQueryAsync();


                                // Commit transaction if everything succeeded
                                await transaction.CommitAsync();

                                // Construct the full file path
                                string filePath = Path.Combine(folderPath, fileName);

                                if (!System.IO.File.Exists(filePath))
                                {
                                    await _log.Db($"File not found at {filePath}", userId, "FILE", true);
                                    return NotFound();
                                }

                                var fileStream = new FileStream(filePath, FileMode.Open, FileAccess.Read);
                                string contentType = GetContentType(Path.GetExtension(filePath));

                                return File(fileStream, contentType, fileName);
                            }
                        }
                        catch (Exception ex)
                        {
                            await transaction.RollbackAsync();
                            await _log.Db("Transaction rolled back. Error: " + ex.Message, userId, "FILE", true);
                            return StatusCode(500, "An error occurred while processing your request.");
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                await _log.Db("An error occurred while retrieving or streaming the file: " + ex.Message, userId, "FILE", true);
                return StatusCode(500, "An error occurred while retrieving or streaming the file.");
            }
        }

        // Range-capable byte serving for pdf.js cover thumbnails: the client
        // renders only page 1, so it fetches just the byte ranges it needs
        // (initial chunk + xref tail + page-1 objects) instead of the whole
        // file. GET-only because the pdf.js range transport issues GETs, and
        // it deliberately skips access-count writes — a single cover render
        // issues several range probes that must not count as views.
        // Visibility matches GetFileById: fetching by id is a shared link.
        [HttpGet("/File/GetFileRange/{fileId}", Name = "GetFileRange")]
        public async Task<IActionResult> GetFileRange(int fileId)
        {
            try
            {
                if (fileId == 0)
                {
                    return BadRequest("File id is missing.");
                }

                using (var connection = new MySqlConnection(_connectionString))
                {
                    await connection.OpenAsync();

                    string sql = @"
                        SELECT file_name, folder_path
                        FROM maxhanna.file_uploads
                        WHERE id = @fileId LIMIT 1;";

                    using (var command = new MySqlCommand(sql, connection))
                    {
                        command.Parameters.AddWithValue("@fileId", fileId);

                        using (var reader = await command.ExecuteReaderAsync())
                        {
                            if (!await reader.ReadAsync())
                            {
                                return NotFound();
                            }

                            string fileName = reader.GetString("file_name");
                            string folderPath = reader.GetString("folder_path");

                            string filePath = Path.Combine(folderPath, fileName);

                            if (!System.IO.File.Exists(filePath))
                            {
                                return NotFound();
                            }

                            string contentType = GetContentType(Path.GetExtension(filePath));

                            // enableRangeProcessing answers Range requests
                            // with 206 Partial Content.
                            return PhysicalFile(filePath, contentType, enableRangeProcessing: true);
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                await _log.Db("An error occurred while serving file range: " + ex.Message, 0, "FILE", true);
                return StatusCode(500, "An error occurred while serving file range.");
            }
        }

        [HttpPost("/File/RecordSelection", Name = "RecordSelection")]
        public async Task<IActionResult> RecordSelection([FromBody] RecordSelectionRequest? request)
        {
            if (request == null || request.FileId == 0)
            {
                return BadRequest("FileId is required");
            }

            try
            {
                using (var connection = new MySqlConnection(_connectionString))
                {
                    await connection.OpenAsync();
                    using (var transaction = await connection.BeginTransactionAsync())
                    {
                        // Update access stats
                        var updateCmd = new MySqlCommand(@"
							UPDATE maxhanna.file_uploads
							SET last_access = UTC_TIMESTAMP(),
								access_count = access_count + 1
							WHERE id = @fileId LIMIT 1;", connection, transaction);

                        updateCmd.Parameters.AddWithValue("@fileId", request.FileId);
                        await updateCmd.ExecuteNonQueryAsync();

                        // Record per-user access if provided 
                        var insertCmd = new MySqlCommand(@"
              INSERT INTO maxhanna.file_access (file_id, user_id, last_access)
              VALUES (@fileId, @userId, UTC_TIMESTAMP())
              ON DUPLICATE KEY UPDATE 
              file_id = VALUES(file_id), 
              last_access = VALUES(last_access),
              access_count = access_count + 1;", connection, transaction);

                        insertCmd.Parameters.AddWithValue("@fileId", request.FileId);
                        insertCmd.Parameters.AddWithValue("@userId", request.UserId ?? 0);
                        await insertCmd.ExecuteNonQueryAsync();
                        await transaction.CommitAsync();
                    }
                }

                return Ok();
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error in RecordSelection: {ex.Message}", request?.UserId ?? 0, "FILE", true);
                return StatusCode(500, "An error occurred while recording file selection.");
            }
        }

        [HttpPost("/File/MakeDirectory", Name = "MakeDirectory")]
        public async Task<IActionResult> MakeDirectory([FromBody] CreateDirectory request, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
        {
            if (!await _log.ValidateUserLoggedIn(request.userId, encryptedUserIdHeader)) return StatusCode(500, "Access Denied.");

            if (request.directory == null)
            {
                _ = _log.Db("POST /File/MakeDirectory ERROR: directoryPath cannot be empty!", request.userId, "FILE", true);
                return StatusCode(500, "POST /File/MakeDirectory ERROR: directoryPath cannot be empty!");
            }

            request.directory = Path.Combine(_baseTarget, WebUtility.UrlDecode(request.directory) ?? "");
            _ = _log.Db($"POST /File/MakeDirectory/ (directoryPath: {request.directory})", request.userId, "FILE", true);
            if (!ValidatePath(request.directory))
            {
                return StatusCode(500, $"Must be within {_baseTarget}");
            }

            try
            {
                if (Directory.Exists(request.directory))
                {
                    _ = _log.Db($"Directory already exists at {request.directory}", request.userId, "FILE", true);
                    return Conflict("Directory already exists.");
                }

                Directory.CreateDirectory(request.directory);

                DateTime uploadDate = DateTime.UtcNow;
                string fileName = Path.GetFileName(request.directory);
                string directoryName = (Path.GetDirectoryName(request.directory) ?? "").Replace("\\", "/");

                string connectionString = _connectionString ?? "";

                using (var connection = new MySqlConnection(connectionString))
                {
                    await connection.OpenAsync();
                    using (var transaction = await connection.BeginTransactionAsync())
                    {
                        if (!directoryName.EndsWith("/"))
                        {
                            directoryName += "/";
                        }

                        var insertCommand = new MySqlCommand(
                           "INSERT INTO maxhanna.file_uploads " +
                           "(user_id, upload_date, file_name, folder_path, is_public, is_folder) " +
                           "VALUES (@user_id, @uploadDate, @fileName, @folderPath, @isPublic, @isFolder);" +
                           "SELECT LAST_INSERT_ID();",
                           connection,
                           transaction);

                        insertCommand.Parameters.AddWithValue("@user_id", request.userId);
                        insertCommand.Parameters.AddWithValue("@uploadDate", uploadDate);
                        insertCommand.Parameters.AddWithValue("@fileName", fileName);
                        insertCommand.Parameters.AddWithValue("@folderPath", directoryName);
                        insertCommand.Parameters.AddWithValue("@isPublic", request.isPublic);
                        insertCommand.Parameters.AddWithValue("@isFolder", 1);

                        int id = 0;
                        object? result = await insertCommand.ExecuteScalarAsync();
                        if (result != null)
                        {
                            id = Convert.ToInt32(result);
                        }

                        await transaction.CommitAsync();
                        return Ok(id);
                    }
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("An error occurred while creating directory. " + ex.Message, request.userId, "FILE", true);
                return StatusCode(500, "An error occurred while creating directory.");
            }
        }
        [HttpGet("/File/GetLatestMeme", Name = "GetLatestMeme")]
        public async Task<IActionResult> GetLatestMeme()
        {
            try
            {
                FileEntry fileEntry;

                // === Phase 1: Get the basic meme data ===
                await using (var connection = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
                {
                    await connection.OpenAsync();

                    string query = @"
                SELECT f.id, f.user_id, u.username, f.file_name, f.folder_path, f.is_public, 
                       f.is_folder, f.upload_date, f.file_type, f.file_size, f.given_file_name, 
                       f.description, f.access_count, 
                       udp.file_id AS display_picture_id, 
                       udp.tag_background_file_id AS background_picture_id 
                FROM file_uploads f 
                LEFT JOIN users u ON u.id = f.user_id 
                LEFT JOIN user_display_pictures udp ON udp.user_id = u.id 
                LEFT JOIN file_topics ft ON f.id = ft.file_id 
                LEFT JOIN topics t ON ft.topic_id = t.id AND t.topic = 'NSFW' 
                WHERE f.folder_path = @memeFolderPath 
                  AND f.is_folder = 0 
                  AND t.id IS NULL 
                ORDER BY f.id DESC 
                LIMIT 1;";

                    await using var command = new MySqlCommand(query, connection);
                    command.Parameters.AddWithValue("@memeFolderPath", _baseTarget + "Meme/");
                    await using var reader = await command.ExecuteReaderAsync();

                    if (!await reader.ReadAsync())
                    {
                        return NotFound("No memes found");
                    }

                    // Extract all data from reader
                    var id = reader.GetInt32("id");
                    var userId = reader.IsDBNull("user_id") ? 0 : reader.GetInt32("user_id");
                    var username = reader.IsDBNull("username") ? "Anonymous" : reader.GetString("username");

                    var fileName = reader.IsDBNull("file_name") ? null : reader.GetString("file_name");
                    var folderPath = reader.IsDBNull("folder_path") ? null : reader.GetString("folder_path");
                    var isPublic = !reader.IsDBNull("is_public") && reader.GetBoolean("is_public");
                    var isFolder = !reader.IsDBNull("is_folder") && reader.GetBoolean("is_folder");

                    var uploadDate = reader.IsDBNull("upload_date") ? (DateTime?)null : reader.GetDateTime("upload_date");
                    var fileType = reader.IsDBNull("file_type") ? null : reader.GetString("file_type");
                    var fileSize = reader.IsDBNull("file_size") ? 0 : reader.GetInt32("file_size");

                    var givenFileName = reader.IsDBNull("given_file_name") ? null : reader.GetString("given_file_name");
                    var description = reader.IsDBNull("description") ? null : reader.GetString("description");

                    var displayPicId = reader.IsDBNull("display_picture_id") ? (int?)null : reader.GetInt32("display_picture_id");
                    var bgPicId = reader.IsDBNull("background_picture_id") ? (int?)null : reader.GetInt32("background_picture_id");

                    var displayPic = displayPicId.HasValue ? new FileEntry(displayPicId.Value) : null;
                    var bgPic = bgPicId.HasValue ? new FileEntry(bgPicId.Value) : null;

                    fileEntry = new FileEntry
                    {
                        Id = id,
                        FileName = fileName,
                        Directory = folderPath,
                        Visibility = isPublic ? "Public" : "Private",
                        IsFolder = isFolder,
                        Date = uploadDate ?? DateTime.MinValue,
                        FileType = fileType,
                        FileSize = fileSize,
                        GivenFileName = givenFileName,
                        Description = description,
                        User = new User(userId, username, displayPic, bgPic)
                    };
                }
                // ← Connection is closed here. Reader is gone.

                // === Phase 2: Enrich the fileEntry (safe to use new connections) ===
                var fileEntries = new List<FileEntry> { fileEntry };

                List<int> fileIds = new List<int>();
                List<int> commentIds = new List<int>();
                List<string> fileIdsParameters = new List<string>();

                GetIdsFromResults(fileEntries, out fileIds, out fileIdsParameters);
                await using (var connection = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
                {
                    await connection.OpenAsync();
                    await GetFileComments(fileEntries, connection, fileIds, commentIds, fileIdsParameters);

                    await FetchAndAttachPollVotesToFileComments(fileEntries);

                    var commentIdsParameters = new List<string>();
                    for (int i = 0; i < commentIds.Count; i++)
                    {
                        commentIdsParameters.Add($"@commentId{i}");
                    }

                    await GetFileReactions(fileEntries, connection, fileIds, commentIds, fileIdsParameters, commentIdsParameters);
                    GetFileTopics(fileEntries, connection, fileIds);
                }
                return Ok(fileEntry);
            }
            catch (Exception ex)
            {
                _ = _log.Db($"An error occurred while getting latest meme: {ex.Message}", 0, "FILE", true);
                return StatusCode(500, "An error occurred while getting latest meme");
            }
        }

        [HttpPost("/File/GetFileViewers", Name = "GetFileViewers")]
        public async Task<IActionResult> GetFileViewers([FromBody] int fileId)
        {
            List<FileAccessLog> accesses = new List<FileAccessLog>();
            try
            {
                using (var connection = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
                {
                    await connection.OpenAsync();

                    string query = @"
            SELECT fa.user_id, fa.last_access, fa.access_count
            FROM file_access fa
            WHERE fa.file_id = @FileId;";

                    using (var command = new MySqlCommand(query, connection))
                    {
                        command.Parameters.AddWithValue("@FileId", fileId);
                        using (var reader = await command.ExecuteReaderAsync())
                        {
                            while (await reader.ReadAsync())
                            {
                                var uid = reader.IsDBNull(reader.GetOrdinal("user_id")) ? 0 : reader.GetInt32("user_id");
                                accesses.Add(new FileAccessLog(
                                  FileId: fileId,
                                  LastAccess: reader.IsDBNull(reader.GetOrdinal("last_access")) ? (DateTime?)null : reader.GetDateTime("last_access"),
                                  AccessCount: reader.IsDBNull(reader.GetOrdinal("access_count")) ? (int?)null : reader.GetInt32("access_count"),
                                  User: new User(uid)
                                ));
                            }
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db($"An error occurred while getting file viewers for FileID {fileId}: {ex.Message}", 0, "FILE", true);
                return StatusCode(500, "An error occurred while getting file viewers for FileID {fileId}");
            }
            return Ok(accesses);
        }

        [HttpPost("/File/Upload", Name = "Upload")]
        public async Task<IActionResult> UploadFiles([FromQuery] string? folderPath, [FromQuery] Boolean? compress, [FromHeader(Name = "Encrypted-UserId")] string encryptedUserIdHeader)
        {
            List<FileEntry> uploaded = new List<FileEntry>();
            try
            {
                if (Request.Form["userId"].Count <= 0)
                {
                    _ = _log.Db($"Invalid user! Returning null.", null, "FILE", true);
                    return BadRequest("No user logged in.");
                }

                var userId = int.Parse(Request.Form["userId"]!);
                if (userId <= 0)
                {
                    _ = _log.Db("Upload rejected: anonymous user (userId <= 0) attempted to upload files.", null, "FILE", true);
                    return BadRequest("No user logged in.");
                }

                // Uploads require a valid, matching session token (the encrypted
                // user id) — anonymous callers (userId 0/undefined) can't upload.
                if (!await _log.ValidateUserLoggedIn(userId, encryptedUserIdHeader))
                {
                    return StatusCode(500, "Access Denied.");
                }

                if (!TryResolveUploadDirectory(folderPath, out var rootUploadDirectory))
                    return BadRequest("Invalid upload path.");

                var isPublic = bool.Parse(Request.Form["isPublic"]!);
                var files = Request.Form.Files;
                int conflicts = 0;
                _ = _log.Db($"POST /File/Upload (user: {userId} folderPath = {folderPath})", userId, "FILE", true);

                if (files == null || files.Count == 0)
                    return BadRequest("No files uploaded.");

                foreach (var file in files)
                {
                    if (file.Length == 0)
                        continue; // Skip empty files

                    if (!TryGetSafeUploadFileName(file.FileName, out var safeFileName))
                        return BadRequest("Invalid file name.");
                    if (!IsAllowedUploadExtension(safeFileName))
                        return BadRequest("File type is not allowed.");

                    var uploadDirectory = rootUploadDirectory;
                    if (!TryResolveUploadFilePath(uploadDirectory, safeFileName, out var filePath))
                        return BadRequest("Invalid upload path.");

                    var conflictingFile = await GetConflictingFile(userId, file, uploadDirectory, isPublic);
                    if (conflictingFile != null)
                    {
                        conflictingFile.IsDuplicate = true; // flag for frontend UI
                        _ = _log.Db($"Cannot upload duplicate files. {conflictingFile.FileName}", userId, "FILE", true);
                        uploaded.Add(conflictingFile);
                        conflicts++;
                    }
                    else
                    {
                        if (!Directory.Exists(uploadDirectory))
                        {
                            Directory.CreateDirectory(uploadDirectory);
                            await InsertDirectoryMetadata(userId, filePath, isPublic);
                        }

                        // Check file type and convert if necessary
                        var convertedFilePath = filePath;
                        int? width = null;
                        int? height = null;
                        int? duration = null;
                        if (compress != null && compress == false)
                        {
                            using (var stream = new FileStream(filePath, FileMode.Create))
                            {
                                await file.CopyToAsync(stream);
                            }
                            // Only probe real media. ROMs and disc images (ISO, CHD, etc.)
                            // are not media files, and FFmpeg would log a failure for them.
                            if (IsImageFile(file) || IsVideoFile(file) || IsAudioFile(file))
                            {
                                // Attempt rich media probe; fall back gracefully if FFmpeg / System.Text.Json assembly load fails
                                try
                                {
                                    (width, height, duration) = await GetMediaInfo(filePath);
                                }
                                catch (Exception exProbe)
                                {
                                    _ = _log.Db($"GetMediaInfo failed (non-fatal) for '{file.FileName}': {exProbe.Message}", userId, "FILE", true);
                                    // Minimal fallback: if it's an image, read basic dimensions; otherwise leave metadata null
                                    try
                                    {
                                        if (IsImageFile(file))
                                        {
                                            (width, height) = GetBasicImageDimensions(filePath);
                                        }
                                    }
                                    catch (Exception exBasic)
                                    {
                                        _ = _log.Db($"Basic dimension fallback failed for '{file.FileName}': {exBasic.Message}", userId, "FILE", true);
                                    }
                                }
                            }
                        }
                        else
                        {
                            if (IsGifFile(file))
                            {
                                // (convertedFilePath, width, height, duration) = await ConvertGifToWebp(file, uploadDirectory);
                                if (!System.IO.File.Exists(filePath))
                                {
                                    using (var stream = new FileStream(filePath, FileMode.Create))
                                    {
                                        await file.CopyToAsync(stream);
                                    }
                                }
                            }
                            else if (IsImageFile(file) && !IsWebPFile(file))
                            {
                                (convertedFilePath, width, height) = await ConvertImageToWebp(file, uploadDirectory);
                            }
                            else if (IsVideoFile(file) && !IsWebMFile(file))
                            {
                                (convertedFilePath, width, height, duration) = await ConvertVideoToWebm(file, uploadDirectory);
                            }
                            else if (IsAudioFile(file) && !file.FileName.EndsWith(".opus"))
                            {
                                convertedFilePath = await ConvertAudioToOpusMP4(file, uploadDirectory);
                            }
                            else
                            {
                                if (!System.IO.File.Exists(filePath))
                                {
                                    using (var stream = new FileStream(filePath, FileMode.Create))
                                    {
                                        await file.CopyToAsync(stream);
                                    }
                                }
                            }
                        }

                        var fileId = await InsertFileIntoDB(userId, file, uploadDirectory, isPublic, convertedFilePath, width, height, duration);
                        var fileEntry = CreateFileEntry(file, userId, isPublic, fileId, convertedFilePath, uploadDirectory, width, height, duration);
                        uploaded.Add(fileEntry);

                        await AppendToSitemapAsync(fileEntry);
                    }
                }
                string message = $"Uploaded {uploaded.Count} files. Conflicts: {conflicts}.";
                if (uploaded.Count > 0)
                {
                    string folder = string.IsNullOrEmpty(folderPath) ? "Uploads" : WebUtility.UrlDecode(folderPath).Replace("/", " ").Trim();
                    string eventText = $"uploaded {uploaded.Count} file{(uploaded.Count > 1 ? "s" : "")} to {folder}"; 
                }
                return Ok(uploaded);
            }
            catch (Exception ex)
            {
                _ = _log.Db("An error occurred while uploading files. " + ex.Message, null, "FILE", true);
                return StatusCode(500, "An error occurred while uploading files.");
            }
        }

        [HttpPost("/File/GetFileEntryById")]
        public async Task<IActionResult> GetFileEntryById(
            [FromBody] FileEntryRequest req,
            [FromQuery] int? userId = null,
            [FromHeader(Name = "Encrypted-UserId")] string? encryptedUserIdHeader = null)
        {
            // Reuse GetDirectory to assemble file, comments, reactions, polls and topics. Ask GetDirectory to filter by fileId and return the first file.
            try
            {
                int? sessionUserId = await GetAuthenticatedUserIdAsync();
                User caller = new User(sessionUserId ?? 0);
                // Call GetDirectory with fileId set; pageSize 1 to narrow results
                FileEntry? file = await GetFullFileEntry(caller, "", null, null, null, 1, 1, req.FileId, null, false, "Latest", false, false, req.IncludeRomMetadata ?? false);
                if (file != null)
                {
                    return Ok(file);
                }
                // If nothing returned, preserve previous behaviour but give clearer logging
                _ = _log.Db($"GetFileEntryById: File {req.FileId} not found or access denied (caller: {(caller != null ? caller.Id.ToString() : "Anonymous")})", sessionUserId ?? 0, "FILE", true);
                return NotFound("File not found or access denied.");
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error in GetFileEntryById (delegating to GetDirectory): {ex.Message}", null, "FILE", true);
                return StatusCode(500, "An error occurred while retrieving file entry.");
            }
        }


        [HttpGet("/File/GetNumberOfFiles", Name = "GetNumberOfFiles")]
        public async Task<IActionResult> GetNumberOfFiles([FromQuery] int userId)
        {
            try
            {
                using (var conn = new MySqlConnection(_connectionString))
                {
                    await conn.OpenAsync();
                    string sql = "SELECT COUNT(*) FROM file_uploads WHERE user_id = @UserId;";
                    using (var cmd = new MySqlCommand(sql, conn))
                    {
                        cmd.Parameters.AddWithValue("@UserId", userId);
                        var result = await cmd.ExecuteScalarAsync();
                        int count = 0;
                        if (result != null && int.TryParse(result.ToString(), out int tmp)) count = tmp;
                        return Ok(count);
                    }
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error fetching file count: " + ex.Message, null, "FILE", true);
                return StatusCode(500, 0);
            }
        }

        [HttpGet("/File/GetNumberOfMemes", Name = "GetNumberOfMemes")]
        public async Task<IActionResult> GetNumberOfMemes([FromQuery] int userId)
        {
            try
            {
                using (var conn = new MySqlConnection(_connectionString))
                {
                    await conn.OpenAsync();
                    string sql = "SELECT COUNT(*) FROM file_uploads WHERE user_id = @UserId AND folder_path = @folderPath;";
                    using (var cmd = new MySqlCommand(sql, conn))
                    {
                        cmd.Parameters.AddWithValue("@folderPath", _baseTarget + "Meme/");
                        cmd.Parameters.AddWithValue("@UserId", userId);
                        var result = await cmd.ExecuteScalarAsync();
                        int count = 0;
                        if (result != null && int.TryParse(result.ToString(), out int tmp)) count = tmp;
                        return Ok(count);
                    }
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error fetching meme count: " + ex.Message, null, "FILE", true);
                return StatusCode(500, 0);
            }
        }

        [HttpGet("/File/GetNumberOfArt", Name = "GetNumberOfArt")]
        public async Task<IActionResult> GetNumberOfArt([FromQuery] int? userId)
        {
            try
            {
                using (var conn = new MySqlConnection(_connectionString))
                {
                    await conn.OpenAsync();
                    string sql;
                    sql = "SELECT COUNT(*) FROM file_uploads WHERE folder_path = @folderPath" + (userId.HasValue ? " AND user_id = @UserId" : "") + ";";

                    using (var cmd = new MySqlCommand(sql, conn))
                    {
                        cmd.Parameters.AddWithValue("@folderPath", _baseTarget + "Art/");
                        if (userId.HasValue)
                        {
                            cmd.Parameters.AddWithValue("@UserId", userId.Value);
                        }
                        var result = await cmd.ExecuteScalarAsync();
                        int count = 0;
                        if (result != null && int.TryParse(result.ToString(), out int tmp)) count = tmp;
                        return Ok(count);
                    }
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error fetching art count: " + ex.Message, null, "FILE", true);
                return StatusCode(500, 0);
            }
        }


        [HttpPost("/File/Edit-Topics", Name = "EditFileTopics")]
        public async Task<IActionResult> EditFileTopics([FromBody] maxhanna.Server.Controllers.DataContracts.Files.EditTopicRequest request)
        {
            int? callerId = await GetAuthenticatedUserIdAsync();
            if (callerId is null) return AccessDenied();
            if (request?.File == null || request.File.Id <= 0) return BadRequest("A file id is required.");

            var ownership = await GetFileOwnershipAsync(_connectionString, request.File.Id);
            if (!ownership.Found) return NotFound("File not found.");
            if (!CanAccessOwnedFile(callerId.Value, ownership)) return FileForbidden();

            try
            {
                string deleteSql = "DELETE FROM maxhanna.file_topics WHERE file_id = @FileId;";
                string insertSql = @"INSERT INTO maxhanna.file_topics (file_id, topic_id) VALUES (@FileId, @TopicId);
									UPDATE maxhanna.file_uploads SET last_updated = UTC_TIMESTAMP(), last_updated_by_user_id = @UserId WHERE id = @FileId AND user_id = @UserId LIMIT 1;";

                using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
                {
                    await conn.OpenAsync();

                    using (var transaction = await conn.BeginTransactionAsync())
                    {
                        try
                        {
                            // Delete existing topics for the story
                            using (var deleteCmd = new MySqlCommand(deleteSql, conn, transaction))
                            {
                                deleteCmd.Parameters.AddWithValue("@FileId", request.File.Id);
                                await deleteCmd.ExecuteNonQueryAsync();
                            }

                            // Insert new topics
                            if (request.Topics != null && request.Topics.Any())
                            {
                                foreach (var topic in request.Topics)
                                {
                                    using (var insertCmd = new MySqlCommand(insertSql, conn, transaction))
                                    {
                                        insertCmd.Parameters.AddWithValue("@FileId", request.File.Id);
                                        insertCmd.Parameters.AddWithValue("@TopicId", topic.Id);
                                        insertCmd.Parameters.AddWithValue("@UserId", callerId.Value);
                                        await insertCmd.ExecuteNonQueryAsync();
                                    }
                                }
                            }

                            // Commit the transaction
                            await transaction.CommitAsync();
                            return Ok("File topics updated successfully.");
                        }
                        catch (Exception ex)
                        {
                            _ = _log.Db("An error occurred while editing file topics." + ex.Message, null, "FILE", true);
                            await transaction.RollbackAsync();
                            throw;
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("An error occurred while editing file topics." + ex.Message, null, "FILE", true);
                return StatusCode(500, "An error occurred while editing file topics.");
            }
        }

        [HttpPost("/File/NotifyFollowersFileUploaded/", Name = "NotifyFollowersFileUploaded")]
        public async Task<bool> NotifyFollowersFileUploaded(NotifyFollowersRequest req)
        {
            if (req.UserId == 0) return false;

            try
            {
                using (var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna")))
                {
                    await conn.OpenAsync();

                    // Get all followers (friends + pending requests)
                    string sql = @"
						-- Users who are friends with the poster
						SELECT friend_id AS follower_id FROM friends WHERE user_id = @userId
						UNION
						-- Users who have pending friend requests from the poster
						-- SELECT receiver_id AS follower_id FROM friend_requests 
						-- WHERE sender_id = @userId AND (status = 'pending' OR status = 'deleted')
						-- UNION
						-- Users who the poster has pending friend requests from
						SELECT sender_id AS follower_id FROM friend_requests 
						WHERE receiver_id = @userId AND (status = 'pending' OR status = 'deleted')";

                    var followerIds = new List<int>();

                    using (var cmd = new MySqlCommand(sql, conn))
                    {
                        cmd.Parameters.AddWithValue("@userId", req.UserId);

                        using (var rdr = await cmd.ExecuteReaderAsync())
                        {
                            while (await rdr.ReadAsync())
                            {
                                followerIds.Add(rdr.GetInt32("follower_id"));
                            }
                        }
                    }

                    // Filter out followers who have blocked notifications
                    var validFollowerIds = new List<int>();
                    foreach (var followerId in followerIds)
                    {
                        if (await _firebaseNotificationService.CanUserNotifyAsync(req.UserId, followerId))
                        {
                            //Console.WriteLine("Notifying user : " + followerId);
                            validFollowerIds.Add(followerId);
                        }
                        else
                        {
                            _ = _log.Db($"Skipping notification to {followerId} - notifications blocked", req.UserId, "FILE");
                        }
                    }

                    // Insert notifications for each valid follower
                    if (validFollowerIds.Count > 0)
                    {
                        string notificationText = $"New {(req.FileCount > 0 ? $"({req.FileCount})" : "")} file{(req.FileCount > 1 ? "s" : "")} uploaded.";
                        string insertSql = @"
                    INSERT INTO notifications 
                    (user_id, from_user_id, file_id, text, date, is_read) 
                    VALUES (@userId, @fromUserId, @fileId, @text, UTC_TIMESTAMP(), 0)";

                        foreach (var followerId in validFollowerIds)
                        {
                            using (var insertCmd = new MySqlCommand(insertSql, conn))
                            {
                                insertCmd.Parameters.AddWithValue("@userId", followerId);
                                insertCmd.Parameters.AddWithValue("@fromUserId", req.UserId);
                                insertCmd.Parameters.AddWithValue("@fileId", req.FileId);
                                insertCmd.Parameters.AddWithValue("@text", notificationText);

                                await insertCmd.ExecuteNonQueryAsync();
                            }
                        }

                        // Send push notifications via shared service
                        _ = _firebaseNotificationService.SendFirebaseNotifications(new NotificationRequest(
                            req.UserId,
                            validFollowerIds.ToArray(),
                            notificationText,
                            null, null, req.FileId, null, null
                        ));
                    }

                    Console.WriteLine($"Notified {validFollowerIds.Count} followers");
                    return true;
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error in NotifyFollowersFileUploaded: {ex.Message}", req.UserId, "FILE", true);
                return false;
            }
        }

        private bool IsWebPFile(IFormFile file)
        {
            var fileExtension = Path.GetExtension(file.FileName).ToLowerInvariant();
            return fileExtension.ToLower() == ".webp";
        }
        private bool IsWebMFile(IFormFile file)
        {
            var fileExtension = Path.GetExtension(file.FileName).ToLowerInvariant();
            return fileExtension.ToLower() == ".webm";
        }
        private bool IsImageFile(IFormFile file)
        {
            var allowedExtensions = new[] { ".jpg", ".jpeg", ".png", ".bmp", ".gif" };
            var fileExtension = Path.GetExtension(file.FileName).ToLowerInvariant();
            return allowedExtensions.Contains(fileExtension);
        }
        private bool IsGifFile(IFormFile file)
        {
            var allowedExtensions = new[] { ".gif" };
            var fileExtension = Path.GetExtension(file.FileName).ToLowerInvariant();
            return allowedExtensions.Contains(fileExtension);
        }
        private bool IsAudioFile(IFormFile file)
        {
            var allowedExtensions = new[] { ".mp3", ".wav", ".ogg", ".flac", ".aac", ".m4a", ".wma", ".opus" };
            var fileExtension = Path.GetExtension(file.FileName).ToLowerInvariant();
            return allowedExtensions.Contains(fileExtension);
        }
        private bool IsVideoFileFromExtensionString(string? fileExtension)
        {
            if (string.IsNullOrWhiteSpace(fileExtension)) return false;
            string[] videoExtensions = { "mp4", "webm", "avi", "mov", "mkv", "flv" };
            return videoExtensions.Contains(fileExtension.ToLower());
        }
        private bool IsVideoFile(IFormFile file)
        {
            var allowedExtensions = new[] { ".mp4", ".avi", ".mov", ".wmv", ".flv", ".mkv" };
            var fileExtension = Path.GetExtension(file.FileName).ToLowerInvariant();
            return allowedExtensions.Contains(fileExtension);
        }
        // Basic fallback dimension reader (used when FFmpeg probing fails and we only need width/height)
        private (int? width, int? height) GetBasicImageDimensions(string path)
        {
            try
            {
                var info = new MagickImageInfo(path);
                if (info.Width > 0 && info.Height > 0)
                {
                    return ((int)info.Width, (int)info.Height);
                }
            }
            catch { }
            return (null, null);
        }
        private async Task<string> ConvertAudioToOpusMP4(IFormFile file, string uploadDirectory)
        {
            var fileNameWithoutExtension = Path.GetFileNameWithoutExtension(file.FileName);
            var opusConvertedFileName = $"{fileNameWithoutExtension}.opus";
            var opusConvertedFilePath = Path.Combine(uploadDirectory, opusConvertedFileName);
            var mp4ConvertedFileName = $"{fileNameWithoutExtension}.mp4";
            var mp4ConvertedFilePath = Path.Combine(uploadDirectory, mp4ConvertedFileName);
            var inputFilePath = Path.Combine(uploadDirectory, file.FileName);

            try
            {
                // Save the input file temporarily
                using (var stream = new FileStream(inputFilePath, FileMode.Create))
                {
                    await file.CopyToAsync(stream);
                }

                var beforeFileSize = new FileInfo(inputFilePath).Length;

                // Convert to Opus
                var opusConversion = FFmpeg.Conversions.New()
                    .AddParameter($"-i \"{inputFilePath}\"")
                    .AddParameter("-c:a libopus")
                    .AddParameter("-b:a 128k")
                    .SetOutput(opusConvertedFilePath);
                await opusConversion.Start();

                // Verify Opus conversion success
                if (!System.IO.File.Exists(opusConvertedFilePath))
                {
                    throw new FileNotFoundException("Opus conversion failed or output file not found.");
                }

                // Convert Opus to MP4
                var mp4Conversion = FFmpeg.Conversions.New()
                    .AddParameter($"-i \"{opusConvertedFilePath}\"")
                    .SetOutput(mp4ConvertedFilePath);
                await mp4Conversion.Start();

                var afterFileSize = new FileInfo(mp4ConvertedFilePath).Length;
                _ = _log.Db($"Audio conversion completed: before [fileName={file.FileName}, fileSize={beforeFileSize} bytes] after [fileName={mp4ConvertedFileName}, fileSize={afterFileSize} bytes]", null, "FILE", true);
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred during audio conversion. " + ex.Message, null, "FILE", true);
            }
            finally
            {
                var beforeFileSize = new FileInfo(inputFilePath).Length;
                var afterFileSize = new FileInfo(mp4ConvertedFilePath).Length;

                if (System.IO.File.Exists(opusConvertedFilePath))
                {
                    System.IO.File.Delete(opusConvertedFilePath);
                }
                if (beforeFileSize > afterFileSize)
                {
                    System.IO.File.Delete(inputFilePath);
                }
                else
                {
                    System.IO.File.Delete(mp4ConvertedFilePath);
                    mp4ConvertedFilePath = inputFilePath;
                }
            }
            return mp4ConvertedFilePath;

        }

        private async Task<(string FilePath, int Width, int Height, int Duration)> ConvertGifToWebp(IFormFile file, string uploadDirectory)
        {
            var fileNameWithoutExtension = Path.GetFileNameWithoutExtension(file.FileName);
            var convertedFileName = $"{fileNameWithoutExtension}.webp";
            var convertedFilePath = Path.Combine(uploadDirectory, convertedFileName);
            var inputFilePath = Path.Combine(uploadDirectory, file.FileName);
            int width = 0;
            int height = 0;
            int duration = 0;

            try
            {
                using (var stream = new FileStream(inputFilePath, FileMode.Create))
                {
                    await file.CopyToAsync(stream);
                }

                var beforeFileSize = new FileInfo(inputFilePath).Length;

                var ffmpegCommand = await FFmpeg.GetMediaInfo(inputFilePath);
                duration = (int)ffmpegCommand.Duration.TotalSeconds;

                var conversion = FFmpeg.Conversions.New()
                    .AddParameter($"-i \"{inputFilePath}\"")
                    .AddParameter("-c:v libwebp")
                    .AddParameter("-lossless 0")
                    .AddParameter("-q:v 75")
                    .AddParameter("-loop 0")
                    .SetOutput(convertedFilePath);

                await conversion.Start();

                var afterFileSize = new FileInfo(convertedFilePath).Length;
                long fileSizeDifference = beforeFileSize - afterFileSize;

                _ = _log.Db($"GIF to WebP conversion: [fileName={file.FileName}, fileType={Path.GetExtension(file.FileName)}, fileSize={beforeFileSize} bytes, compression={fileSizeDifference} bytes]", null, "FILE", true);

                (width, height) = await GetMediaDimensions(convertedFilePath);
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred during GIF conversion. " + ex.Message, null, "FILE", true);
            }
            finally
            {
                var beforeFileSize = new FileInfo(inputFilePath).Length;
                var afterFileSize = new FileInfo(convertedFilePath).Length;

                if (beforeFileSize > afterFileSize)
                {
                    System.IO.File.Delete(inputFilePath);
                }
                else
                {
                    System.IO.File.Delete(convertedFilePath);
                    convertedFilePath = inputFilePath;
                }

            }

            return (convertedFilePath, width, height, duration);
        }

        private async Task<(string FilePath, int Width, int Height)> ConvertImageToWebp(IFormFile file, string uploadDirectory)
        {
            var fileNameWithoutExtension = Path.GetFileNameWithoutExtension(file.FileName);
            var convertedFileName = $"{fileNameWithoutExtension}.webp";
            var convertedFilePath = Path.Combine(uploadDirectory, convertedFileName);
            var width = 0;
            var height = 0;
            try
            {
                using (var image = new MagickImage(file.OpenReadStream()))
                {
                    var beforeFileSize = file.Length;

                    // 75 matches the default quality the previous WebP encoder used.
                    image.Format = MagickFormat.WebP;
                    image.Quality = 75;
                    await image.WriteAsync(convertedFilePath);

                    var afterFileSize = new FileInfo(convertedFilePath).Length;
                    width = (int)image.Width;
                    height = (int)image.Height;
                    long fileSizeDifference = beforeFileSize - afterFileSize;
                    _ = _log.Db($"Image to WebP conversion: [fileName={file.FileName}, fileType={Path.GetExtension(file.FileName)}, fileSize={beforeFileSize} bytes, compression={fileSizeDifference} bytes]", null, "FILE", true);
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error occurred during image conversion. " + ex.Message, null, "FILE", true);
            }

            if (System.IO.File.Exists(convertedFilePath) && width == 0 || height == 0)
            {
                (width, height) = await GetMediaDimensions(convertedFilePath);
            }
            return (convertedFilePath, width, height);
        }

        /// <summary>Hard cap on the in-request video encode. The upload response cannot
        /// return until the encode finishes, and anything sitting in front of the server
        /// (CDN / reverse proxy) kills a request that takes too long long before this.</summary>
        private const int VideoConversionTimeoutSeconds = 45;

        private async Task<(string FilePath, int Width, int Height, int Duration)> ConvertVideoToWebm(IFormFile file, string uploadDirectory)
        {
            var fileNameWithoutExtension = Path.GetFileNameWithoutExtension(file.FileName);
            var convertedFileName = $"{fileNameWithoutExtension}.webm";
            var convertedFilePath = Path.Combine(uploadDirectory, convertedFileName);
            var inputFilePath = Path.Combine(uploadDirectory, file.FileName);
            int width = 0;
            int height = 0;
            int duration = 0;
            try
            {
                using (var stream = new FileStream(inputFilePath, FileMode.Create))
                {
                    await file.CopyToAsync(stream);
                }

                var beforeFileSize = new FileInfo(inputFilePath).Length;

                _ = _log.Db("attempting to convert " + inputFilePath, null, "FILE", true);
                var ffmpegCommand = await FFmpeg.GetMediaInfo(inputFilePath);
                duration = (int)ffmpegCommand.Duration.TotalSeconds;

                // The upload response stays open until this encode finishes, so a slow
                // encode outlives the browser/proxy timeout: the client reports a failed
                // upload while the server still completes and saves the file. VP9 on the
                // snippet default (single "good" pass) can take minutes for a short clip,
                // so encode multi-threaded in realtime mode and hard-cap the runtime. If
                // the cap is hit, or the WebM is not smaller than the source, the original
                // file is kept and the upload still returns.
                var conversion = FFmpeg.Conversions.New()
                    .AddParameter($"-i \"{inputFilePath}\"")
                    .AddParameter("-c:v libvpx-vp9")
                    .AddParameter("-crf 32")
                    .AddParameter("-b:v 0")
                    .AddParameter("-deadline realtime")
                    .AddParameter("-cpu-used 8")
                    .AddParameter("-row-mt 1")
                    .AddParameter("-threads 8")
                    .AddParameter("-c:a libopus")
                    .AddParameter("-b:a 96k")
                    .SetOutput(convertedFilePath);

                using (var conversionTimeout = new CancellationTokenSource(TimeSpan.FromSeconds(VideoConversionTimeoutSeconds)))
                {
                    await conversion.Start(conversionTimeout.Token);
                }

                var afterFileSize = new FileInfo(convertedFilePath).Length;
                var ffProbe = await FFmpeg.GetMediaInfo(inputFilePath);
                var videoStream = ffProbe.VideoStreams.FirstOrDefault();

                if (videoStream != null)
                {
                    width = videoStream.Width;
                    height = videoStream.Height;
                }
                long fileSizeDifference = beforeFileSize - afterFileSize;
                _ = _log.Db($"Video to WebM conversion: [fileName={file.FileName}, fileType={Path.GetExtension(file.FileName)}, fileSize={afterFileSize} bytes, compressed={fileSizeDifference} bytes]", null, "FILE", true);
                if (beforeFileSize > afterFileSize)
                {
                    System.IO.File.Delete(inputFilePath);
                }
                else
                {
                    System.IO.File.Delete(convertedFilePath);
                    convertedFilePath = inputFilePath;
                }

            }
            catch (Exception ex)
            {
                if (ex.Message.Contains(" already exists. Exiting."))
                {
                    _ = _log.Db("Converted file already exists, Returning converted file", null, "FILE", true);
                }
                else
                {
                    // A capped or failed encode leaves a truncated WebM behind: drop it, so a
                    // later upload of the same name is never served an unplayable file, and keep
                    // the source instead.
                    try
                    {
                        if (System.IO.File.Exists(convertedFilePath))
                        {
                            System.IO.File.Delete(convertedFilePath);
                        }
                    }
                    catch { }

                    if (System.IO.File.Exists(inputFilePath))
                    {
                        convertedFilePath = inputFilePath;
                        _ = _log.Db("Error occurred during video conversion. Returning Unconverted file. " + ex.Message, null, "FILE", true);
                    }
                }
                _ = _log.Db("Error occurred during video conversion. " + ex.Message, null, "FILE", true);
            }

            if (System.IO.File.Exists(convertedFilePath) && width == 0 || height == 0)
            {
                (width, height) = await GetMediaDimensions(convertedFilePath);
            }
            return (convertedFilePath, width, height, duration);
        }
        private async Task<(int Width, int Height)> GetMediaDimensions(string filePath)
        {
            try
            {
                var probe = await FFmpeg.GetMediaInfo(filePath);
                var videoStream = probe.VideoStreams.FirstOrDefault();
                if (videoStream != null)
                {
                    return (videoStream.Width, videoStream.Height);
                }
                return (0, 0);
            }
            catch (Exception ex)
            {
                _ = _log.Db("Error getting media dimensions, " + ex.Message, null, "FILE", true);
                return (0, 0);
            }
        }

        private async Task InsertDirectoryMetadata(int userId, string directoryPath, bool isPublic)
        {
            using (var connection = new MySqlConnection(_connectionString))
            {
                await connection.OpenAsync();
                var directoryName = (Path.GetFileName(Path.GetDirectoryName(directoryPath.TrimEnd('/'))) ?? "").Replace("\\", "/");
                var directoryPathTrimmed = (Path.GetDirectoryName(directoryPath.TrimEnd('/')) ?? "").Replace("\\", "/").TrimEnd('/') + '/';
                var command = new MySqlCommand(
                    @$"INSERT INTO maxhanna.file_uploads 
                    (user_id, file_name, upload_date, folder_path, is_public, is_folder, file_size) 
                VALUES 
                    (@user_id, @fileName, @uploadDate, @folderPath, @isPublic, @isFolder, @file_size);"
                , connection);
                command.Parameters.AddWithValue("@user_id", userId);
                command.Parameters.AddWithValue("@fileName", directoryName);
                command.Parameters.AddWithValue("@uploadDate", DateTime.UtcNow);
                command.Parameters.AddWithValue("@folderPath", directoryPathTrimmed);
                command.Parameters.AddWithValue("@isPublic", isPublic);
                command.Parameters.AddWithValue("@isFolder", true);
                command.Parameters.AddWithValue("@file_size", 0);

                await command.ExecuteScalarAsync();
                _ = _log.Db($"Uploaded folder: {directoryName}, Path: {directoryPath}", userId, "FILE", true);
            }
        }

        private async Task<int> InsertFileIntoDB(int userId, IFormFile file, string uploadDirectory, bool isPublic, string convertedFilePath, int? width, int? height, int? duration)
        {
            using (var connection = new MySqlConnection(_connectionString))
            {
                await connection.OpenAsync();

                string fileName = Path.GetFileName(convertedFilePath);
                long fileSize = new FileInfo(convertedFilePath).Length;
                DateTime uploadDate = DateTime.UtcNow;

                var command = new MySqlCommand(
                @"INSERT IGNORE INTO maxhanna.file_uploads 
            (user_id, file_name, upload_date, folder_path, is_public, is_folder, file_size, width, height, last_updated, last_updated_by_user_id, duration)  
          VALUES 
            (@user_id, @fileName, UTC_TIMESTAMP(), @folderPath, @isPublic, @isFolder, @file_size, @width, @height, UTC_TIMESTAMP(), @user_id, @duration); 
          SELECT LAST_INSERT_ID();", connection);

                command.Parameters.AddWithValue("@user_id", userId);
                command.Parameters.AddWithValue("@fileName", fileName);
                command.Parameters.AddWithValue("@folderPath", uploadDirectory ?? "");
                command.Parameters.AddWithValue("@isPublic", isPublic);
                command.Parameters.AddWithValue("@width", width);
                command.Parameters.AddWithValue("@height", height);
                command.Parameters.AddWithValue("@isFolder", false);
                command.Parameters.AddWithValue("@file_size", fileSize);
                command.Parameters.AddWithValue("@duration", duration);

                var fileId = await command.ExecuteScalarAsync();
                int newFileId = Convert.ToInt32(fileId);

                if (newFileId == 0) // Means INSERT was ignored, so fetch the existing ID
                {
                    _ = _log.Db("Ignoring, file already exists: " + fileName, userId, "FILE", true);
                    var fetchCommand = new MySqlCommand(
                        @"SELECT id FROM maxhanna.file_uploads 
                  WHERE user_id = @user_id AND file_name = @fileName 
                  LIMIT 1;", connection);

                    fetchCommand.Parameters.AddWithValue("@user_id", userId);
                    fetchCommand.Parameters.AddWithValue("@fileName", fileName);

                    var existingFileId = await fetchCommand.ExecuteScalarAsync();
                    return Convert.ToInt32(existingFileId ?? 0); // Return existing ID
                }

                return newFileId; // Return new ID if inserted
            }
        }


        private FileEntry CreateFileEntry(IFormFile file, int userId, bool isPublic, int fileId, string filePath, string uploadDirectory, int? height, int? width, int? duration)
        {
            return new FileEntry
            {
                Id = fileId,
                FileName = Path.GetFileName(filePath),
                Directory = uploadDirectory,
                Visibility = isPublic ? "Public" : "Private",
                User = new User(userId),
                IsFolder = false,
                FileComments = null,
                Date = DateTime.UtcNow,
                LastAccess = DateTime.UtcNow,
                SharedWith = string.Empty,
                FileType = Path.GetExtension(filePath).TrimStart('.'),
                FileSize = (int)new FileInfo(filePath).Length,
                Height = height,
                Width = width,
                Duration = duration,
            };
        }
        private async Task<FileEntry?> GetConflictingFile(int userId, IFormFile file, string folderPath, bool isPublic)
        {
            var convertedFileName = "";
            if (IsImageFile(file))
            {
                var fileNameWithoutExtension = Path.GetFileNameWithoutExtension(file.FileName);
                convertedFileName = $"{fileNameWithoutExtension}.webp";
            }
            else if (IsVideoFile(file))
            {
                var fileNameWithoutExtension = Path.GetFileNameWithoutExtension(file.FileName);
                convertedFileName = $"{fileNameWithoutExtension}.webm";
            }

            //_ = _log.Db("Checking for duplicated files : " + (!string.IsNullOrEmpty(convertedFileName) ? convertedFileName : file.FileName));

            using (var connection = new MySqlConnection(_connectionString))
            {
                await connection.OpenAsync();

                var command = new MySqlCommand(
                    @"SELECT 
                        f.id AS fileId, 
                        f.file_name, 
                        f.folder_path, 
                        f.file_type, 
                        f.is_public, 
                        f.is_folder, 
                        f.width, 
                        f.height, 
                        f.file_size, 
                        f.user_id, 
                        u.username AS username, 
                        f.shared_with,  
                        f.shared_with_json,
                        f.upload_date AS date, 
                        fc.id AS commentId, 
                        fc.user_id AS commentUserId,  
                        fc.comment AS commentText,  
                        f.given_file_name,
                        f.description,
                        f.last_updated as file_data_updated,
                        f.last_access as last_access
                    FROM 
                        maxhanna.file_uploads f    
                    LEFT JOIN 
                        maxhanna.comments fc ON fc.file_id = f.id 
                    LEFT JOIN 
                        maxhanna.users u ON u.id = f.user_id 
                    LEFT JOIN 
                        maxhanna.users uc ON fc.user_id = uc.id   
					LEFT JOIN 
							maxhanna.user_display_pictures udp ON udp.user_id = uc.id
                    WHERE 
                        (f.file_name = @fileName OR f.file_name = @originalFileName)
                        AND f.folder_path = @folderPath 
                        AND (
                            f.is_public = @isPublic OR 
                            f.user_id = @userId OR 
                            JSON_CONTAINS(f.shared_with_json, CAST(@userId AS JSON))
                        ) 
                    GROUP BY 
                        f.id, u.username, f.file_name, f.folder_path, f.file_type, f.is_public, f.is_folder, f.user_id, fc.id, uc.username, fc.comment, f.given_file_name, f.description, f.last_updated, udp.file_id 
                    LIMIT 1;",
                    connection);

                command.Parameters.AddWithValue("@userId", userId);
                command.Parameters.AddWithValue("@fileName", !string.IsNullOrEmpty(convertedFileName) ? convertedFileName : file.FileName);
                command.Parameters.AddWithValue("@originalFileName", file.FileName);
                command.Parameters.AddWithValue("@folderPath", folderPath);
                command.Parameters.AddWithValue("@isPublic", isPublic);

                using (var reader = await command.ExecuteReaderAsync())
                {
                    if (await reader.ReadAsync())
                    {
                        var id = reader.GetInt32("fileId");
                        var user_id = reader.GetInt32("user_id");
                        var userName = reader.GetString("username");
                        var fileType = reader.IsDBNull(reader.GetOrdinal("file_type")) ? string.Empty : reader.GetString("file_type");
                        var shared_with = reader.IsDBNull(reader.GetOrdinal("shared_with")) ? string.Empty : reader.GetString("shared_with");
                        int? width = reader.IsDBNull(reader.GetOrdinal("width")) ? null : reader.GetInt32("width");
                        int? height = reader.IsDBNull(reader.GetOrdinal("height")) ? null : reader.GetInt32("height");
                        int fileSize = reader.IsDBNull(reader.GetOrdinal("file_size")) ? 0 : reader.GetInt32("file_size");
                        var isFolder = reader.GetBoolean("is_folder");
                        var lastAccess = reader.GetDateTime("last_access");

                        var date = reader.GetDateTime("date");


                        var fileEntry = new FileEntry();
                        fileEntry.Id = id;
                        fileEntry.FileName = !string.IsNullOrEmpty(convertedFileName) ? convertedFileName : file.FileName;
                        fileEntry.Visibility = isPublic ? "Public" : "Private";
                        fileEntry.SharedWith = shared_with;
                        fileEntry.User = new User(user_id, userName);
                        fileEntry.IsFolder = isFolder;
                        fileEntry.FileType = fileType;
                        fileEntry.FileComments = new List<FileComment>();
                        fileEntry.Date = date;
                        fileEntry.GivenFileName = reader.IsDBNull(reader.GetOrdinal("given_file_name")) ? null : reader.GetString("given_file_name");
                        fileEntry.Description = reader.IsDBNull(reader.GetOrdinal("description")) ? null : reader.GetString("description");
                        fileEntry.LastUpdated = reader.IsDBNull(reader.GetOrdinal("file_data_updated")) ? null : reader.GetDateTime("file_data_updated");

                        fileEntry.Width = width;
                        fileEntry.Height = height;
                        fileEntry.FileSize = fileSize;
                        fileEntry.LastAccess = lastAccess;


                        if (!reader.IsDBNull(reader.GetOrdinal("commentId")))
                        {
                            do
                            {
                                var commentId = reader.GetInt32("commentId");
                                var commentUserId = reader.GetInt32("commentUserId");
                                var commentText = reader.GetString("commentText");

                                var fileComment = new FileComment
                                {
                                    Id = commentId,
                                    FileId = id,
                                    User = new User(commentUserId),
                                    CommentText = commentText,
                                };

                                fileEntry.FileComments!.Add(fileComment);
                            } while (await reader.ReadAsync());
                        }

                        return fileEntry;
                    }
                }
            }
            return null;
        }

        [HttpPost("/File/Hide/", Name = "HideFile")]
        public async Task<IActionResult> HideFile([FromBody] HideFileRequest request)
        {
            int? callerId = await GetAuthenticatedUserIdAsync();
            if (callerId is null) return AccessDenied();
            if (request == null || request.FileId <= 0) return BadRequest("A file id is required.");

            try
            {
                using (var connection = new MySqlConnection(_connectionString))
                {
                    await connection.OpenAsync();
                    using (var transaction = await connection.BeginTransactionAsync())
                    {
                        var checkCommand = new MySqlCommand(
                          "SELECT COUNT(*) FROM maxhanna.hidden_files WHERE user_id = @userId AND file_id = @fileId",
                          connection, transaction);
                        checkCommand.Parameters.AddWithValue("@userId", callerId.Value);
                        checkCommand.Parameters.AddWithValue("@fileId", request.FileId);

                        var isHidden = Convert.ToInt32(await checkCommand.ExecuteScalarAsync()) > 0;

                        if (isHidden)
                        {
                            var unhideCommand = new MySqlCommand(
                              "DELETE FROM maxhanna.hidden_files WHERE user_id = @userId AND file_id = @fileId",
                              connection, transaction);
                            unhideCommand.Parameters.AddWithValue("@userId", callerId.Value);
                            unhideCommand.Parameters.AddWithValue("@fileId", request.FileId);

                            await unhideCommand.ExecuteNonQueryAsync();
                            _ = _log.Db($"File {request.FileId} unhidden for user {callerId.Value}", callerId.Value, "FILE");
                        }
                        else
                        {
                            var hideCommand = new MySqlCommand(
                              "INSERT INTO maxhanna.hidden_files (user_id, file_id) VALUES (@userId, @fileId)",
                              connection, transaction);
                            hideCommand.Parameters.AddWithValue("@userId", callerId.Value);
                            hideCommand.Parameters.AddWithValue("@fileId", request.FileId);

                            await hideCommand.ExecuteNonQueryAsync();
                            _ = _log.Db($"File {request.FileId} hidden for user {callerId.Value}", callerId.Value, "FILE");
                        }

                        await transaction.CommitAsync();

                        return Ok(isHidden ? "File unhidden successfully." : "File hidden successfully.");
                    }
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("An error occurred while toggling file visibility. " + ex.Message, callerId.Value, "FILE", true);
                return StatusCode(500, "An error occurred while toggling file visibility.");
            }
        }

        [HttpPost("/File/Unhide/", Name = "UnhideFile")]
        public async Task<IActionResult> UnhideFile([FromBody] HideFileRequest request)
        {
            int? callerId = await GetAuthenticatedUserIdAsync();
            if (callerId is null) return AccessDenied();
            if (request == null || request.FileId <= 0) return BadRequest("A file id is required.");

            try
            {
                using (var connection = new MySqlConnection(_connectionString))
                {
                    await connection.OpenAsync();
                    using (var transaction = await connection.BeginTransactionAsync())
                    {
                        // Remove from hidden_files table for the session user only.
                        var unhideCommand = new MySqlCommand(
                            "DELETE FROM maxhanna.hidden_files WHERE user_id = @userId AND file_id = @fileId",
                            connection, transaction);
                        unhideCommand.Parameters.AddWithValue("@userId", callerId.Value);
                        unhideCommand.Parameters.AddWithValue("@fileId", request.FileId);

                        await unhideCommand.ExecuteNonQueryAsync();

                        // Commit transaction
                        await transaction.CommitAsync();
                    }
                }

                _ = _log.Db($"File {request.FileId} unhidden successfully for user {callerId.Value}", callerId.Value, "FILE");
                return Ok("File unhidden successfully.");
            }
            catch (Exception ex)
            {
                _ = _log.Db("An error occurred while unhiding the file. " + ex.Message, callerId.Value, "FILE", true);
                return StatusCode(500, "An error occurred while unhiding the file.");
            }
        }

        [HttpDelete("/File/Delete/", Name = "DeleteFileOrDirectory")]
        public async Task<IActionResult> DeleteFileOrDirectory([FromBody] DeleteFileOrDirectory request)
        {
            int? callerId = await GetAuthenticatedUserIdAsync();
            if (callerId is null) return AccessDenied();
            if (request?.file == null || request.file.Id <= 0) return BadRequest("A file or directory id is required.");

            var ownership = await GetFileOwnershipAsync(_connectionString, request.file.Id);
            if (!ownership.Found) return NotFound("File or directory not found.");
            if (!CanAccessOwnedFile(callerId.Value, ownership, allowShared: true))
                return StatusCode(StatusCodes.Status403Forbidden, new { error = "You do not have permission to delete this file or directory." });

            // Ensure baseTarget ends with a forward slash
            string filePath;

            try
            {
                using (var connection = new MySqlConnection(_connectionString))
                {
                    connection.Open();
                    _ = _log.Db($"Opened connection to database for deleting file or directory with id {request.file.Id}", callerId.Value, "FILE", true);

                    using (var transaction = connection.BeginTransaction())
                    {
                        // Check for ownership
                        var ownershipCommand = new MySqlCommand(
                            "SELECT user_id, file_name, folder_path, is_folder, shared_with FROM maxhanna.file_uploads WHERE id = @fileId",
                            connection, transaction);
                        ownershipCommand.Parameters.AddWithValue("@fileId", request.file.Id);

                        var ownershipReader = ownershipCommand.ExecuteReader();
                        if (!ownershipReader.Read())
                        {
                            _ = _log.Db($"File or directory with id {request.file.Id} not found.", callerId.Value, "FILE", true);
                            return NotFound("File or directory not found.");
                        }

                        var userId = ownershipReader.GetInt32("user_id");
                        var sharedWith = ownershipReader.IsDBNull(ownershipReader.GetOrdinal("shared_with")) ? string.Empty : ownershipReader.GetString("shared_with");

                        if (!sharedWith.Split(',').Contains(callerId.Value.ToString())
                           && userId != callerId.Value)
                        {
                            _ = _log.Db($"User {callerId.Value} does not have ownership of {request.file.FileName}", callerId.Value, "FILE", true);
                            return StatusCode(409, "You do not have permission to delete this file or directory.");
                        }

                        var fileName = ownershipReader.GetString("file_name");
                        var folderPath = ownershipReader.GetString("folder_path").Replace("\\", "/").TrimEnd('/') + "/";
                        var isFolder = ownershipReader.GetBoolean("is_folder");

                        filePath = Path.Combine(_baseTarget, folderPath.TrimStart('/'), fileName).Replace("\\", "/");
                        ownershipReader.Close();

                        if (!ValidatePath(filePath, forDelete: true)) { return BadRequest($"Cannot delete: {filePath}"); }

                        _ = _log.Db($"User {callerId.Value} has ownership. Proceeding with deletion. File Path: {filePath}", callerId.Value, "FILE", true);

                        // Proceed with deletion if ownership is confirmed
                        if (isFolder)
                        {
                            if (Directory.Exists(filePath))
                            {
                                Directory.Delete(filePath, true);
                                _ = _log.Db($"Directory deleted at {filePath}", null, "FILE", true);
                            }
                            else
                            {
                                _ = _log.Db($"Directory not found at {filePath}", null, "FILE", true);
                            }

                            if (filePath.TrimEnd('/') + "/" != _baseTarget.TrimEnd('/') + "/")
                            {
                                var innerDeleteCommand = new MySqlCommand(
                                    "DELETE FROM maxhanna.file_uploads WHERE folder_path LIKE CONCAT(@FolderPath, '%')",
                                    connection, transaction);
                                innerDeleteCommand.Parameters.AddWithValue("@FolderPath", filePath.TrimEnd('/') + "/");
                                //_ = _log.Db(innerDeleteCommand.CommandText);
                                innerDeleteCommand.ExecuteNonQuery();
                            }
                        }
                        else
                        {
                            if (System.IO.File.Exists(filePath))
                            {
                                System.IO.File.Delete(filePath);
                                _ = _log.Db($"File deleted at {filePath}", callerId.Value, "FILE", true);
                            }
                            else
                            {
                                _ = _log.Db($"File not found at {filePath}", callerId.Value, "FILE", true);
                            }
                        }

                        var deleteCommand = new MySqlCommand(
                            "DELETE FROM maxhanna.file_uploads WHERE id = @fileId",
                            connection, transaction);
                        deleteCommand.Parameters.AddWithValue("@fileId", request.file.Id);
                        deleteCommand.ExecuteNonQuery();

                        _ = _log.Db($"Record deleted from database for file or directory with id {request.file.Id}", callerId.Value, "FILE", true);

                        // Commit transaction
                        transaction.Commit();
                    }
                }
                if (!request.file.IsFolder)
                {
                    await RemoveFromSitemapAsync(request.file.Id);
                }
                _ = _log.Db($"File or directory deleted successfully at {filePath}", callerId.Value, "FILE", true);
                return Ok("File or directory deleted successfully.");
            }
            catch (Exception ex)
            {
                _ = _log.Db("An error occurred while deleting file or directory." + ex.Message, callerId.Value, "FILE", true);
                return StatusCode(500, "An error occurred while deleting file or directory.");
            }
        }


        [HttpPost("/File/MassDelete/", Name = "MassDelete")]
        public async Task<IActionResult> MassDelete([FromBody] MassDeleteRequest request)
        {
            int? callerId = await GetAuthenticatedUserIdAsync();
            if (callerId is null) return AccessDenied();

            var results = new List<object>();
            foreach (var id in request.FileIds ?? new List<int>())
            {
                try
                {
                    var delRes = await DeleteFileOrDirectory(new DeleteFileOrDirectory(callerId.Value, new FileEntry { Id = id }));
                    if (delRes is ObjectResult obj)
                    {
                        results.Add(new { FileId = id, Status = obj.StatusCode ?? 200, Value = obj.Value?.ToString() });
                    }
                    else if (delRes is StatusCodeResult sc)
                    {
                        results.Add(new { FileId = id, Status = sc.StatusCode });
                    }
                    else
                    {
                        results.Add(new { FileId = id, Status = 200 });
                    }
                }
                catch (Exception ex)
                {
                    results.Add(new { FileId = id, Status = 500, Error = ex.Message });
                }
            }
            return Ok(results);
        }
        [HttpPost("/File/Move/", Name = "MoveFile")]
        public async Task<IActionResult> MoveFile([FromBody] MoveFileRequest request)
        {
            int? callerId = await GetAuthenticatedUserIdAsync();
            if (callerId is null) return AccessDenied();
            if (request == null) return BadRequest("A move request is required.");

            var ownership = request.FileId is int requestedFileId && requestedFileId > 0
                ? await GetFileOwnershipAsync(_connectionString, requestedFileId)
                : default;

            try
            {
                // Read inputFile and destinationFolder from request body and decode
                var inputFile = (request.InputFile ?? "").TrimStart('/');
                var destinationFolder = (request.DestinationFolder ?? "").TrimStart('/');

                // If a fileId was provided, look up the exact folder_path and file_name from DB to avoid relying on client-provided filename
                string resolvedInputPath = string.Empty;
                if (request.FileId != null && request.FileId > 0)
                {
                    if (!ownership.Found) return NotFound("File not found.");
                    if (!CanAccessOwnedFile(callerId.Value, ownership)) return FileForbidden();

                    using var conn = new MySqlConnection(_connectionString);
                    conn.Open();
                    var cmd = new MySqlCommand("SELECT folder_path, file_name, is_folder FROM maxhanna.file_uploads WHERE id = @fileId LIMIT 1", conn);
                    cmd.Parameters.AddWithValue("@fileId", request.FileId.Value);
                    using var rdr = cmd.ExecuteReader();
                    if (rdr.Read())
                    {
                        var folder = rdr.IsDBNull("folder_path") ? "" : rdr.GetString("folder_path").Replace("\\", "/").TrimStart('/');
                        var fileName = rdr.IsDBNull("file_name") ? "" : rdr.GetString("file_name");
                        var isFolder = rdr.IsDBNull("is_folder") ? false : rdr.GetBoolean("is_folder");
                        resolvedInputPath = Path.Combine(_baseTarget, folder, fileName).Replace("\\", "/");
                    }
                    rdr.Close();
                }

                // Fallback to the client-provided inputFile query if we couldn't resolve by id
                if (string.IsNullOrEmpty(resolvedInputPath))
                {
                    resolvedInputPath = Path.Combine(_baseTarget, inputFile).Replace("\\", "/");
                }

                var resolvedDestination = Path.Combine(_baseTarget, destinationFolder ?? "").Replace("\\", "/");

                if (!ValidatePath(resolvedInputPath) || !ValidatePath(resolvedDestination))
                {
                    _ = _log.Db($"Invalid path: inputFile = {resolvedInputPath}, destinationFolder = {resolvedDestination}", callerId.Value, "FILE", true);
                    return NotFound("Invalid path.");
                }

                // Path-based moves still require the caller to own the source folder.
                if (request.FileId == null || request.FileId <= 0)
                {
                    if (!CanMoveFile(resolvedInputPath, callerId.Value))
                    {
                        _ = _log.Db($"Cannot move file: {resolvedInputPath} to {resolvedDestination}. Insufficient Privileges for user {callerId.Value}.", callerId.Value, "FILE", true);
                        return FileForbidden();
                    }
                }

                if (System.IO.File.Exists(resolvedInputPath))
                {
                    string fileName = Path.GetFileName(resolvedInputPath).Replace("\\", "/");
                    string newFilePath = Path.Combine(resolvedDestination, fileName).Replace("\\", "/");
                    System.IO.File.Move(resolvedInputPath, newFilePath);

                    await UpdateFilePathInDatabase(resolvedInputPath, newFilePath);

                    _ = _log.Db($"File moved from {resolvedInputPath} to {newFilePath}", null, "FILE", true);
                    return Ok("File moved successfully.");
                }
                else if (Directory.Exists(resolvedInputPath))
                {
                    MoveDirectory(resolvedInputPath, resolvedDestination);

                    await UpdateDirectoryPathInDatabase(resolvedInputPath, resolvedDestination);

                    _ = _log.Db($"Directory moved from {resolvedInputPath} to {resolvedDestination}", null, "FILE", true);
                    return Ok("Directory moved successfully.");
                }
                else
                {
                    _ = _log.Db($"Input file or directory not found at {resolvedInputPath}", null, "FILE", true);
                    return NotFound("Input file or directory not found.");
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("An error occurred while moving the file or directory." + ex.Message, null, "FILE", true);
                return StatusCode(500, "An error occurred while moving the file or directory.");
            }
        }

        [HttpPost("/File/Share/{fileId}", Name = "ShareFile")]
        public async Task<IActionResult> ShareFileRequest([FromBody] ShareFileRequest request, int fileId)
        {
            int? callerId = await GetAuthenticatedUserIdAsync();
            if (callerId is null) return AccessDenied();
            if (request == null || fileId <= 0 || request.User2Id <= 0)
                return BadRequest("A file id and target user id are required.");

            var ownership = await GetFileOwnershipAsync(_connectionString, fileId);
            if (!ownership.Found) return NotFound("File not found.");
            if (!CanAccessOwnedFile(callerId.Value, ownership)) return FileForbidden();

            _ = _log.Db($"GET /File/Share/{fileId} (for user: {callerId.Value} to user: {request.User2Id})", callerId.Value, "FILE", true);

            string updateSql = @"
                UPDATE maxhanna.file_uploads 
                SET shared_with = 
                    CASE 
                        WHEN shared_with IS NULL OR shared_with = '' THEN @user2id
                        ELSE CONCAT(shared_with, ',', @user2id) 
                    END 
                WHERE id = @fileId 
                AND (
                    shared_with IS NULL 
                    OR NOT JSON_CONTAINS(shared_with_json, CAST(@user2id AS JSON))
                )";

            string selectSql = "SELECT id, folder_path FROM maxhanna.file_uploads WHERE id = @fileId";

            try
            {
                using (var conn = new MySqlConnection(_connectionString))
                {
                    await conn.OpenAsync();

                    // Find the file's path
                    string? filePath = null;
                    using (var selectCmd = new MySqlCommand(selectSql, conn))
                    {
                        selectCmd.Parameters.AddWithValue("@fileId", fileId);
                        using (var reader = await selectCmd.ExecuteReaderAsync())
                        {
                            if (await reader.ReadAsync())
                            {
                                filePath = reader["folder_path"].ToString();
                            }
                        }
                    }

                    if (filePath == null)
                    {
                        _ = _log.Db("Returned 500: File path not found", null, "FILE", true);
                        return StatusCode(500, "File path not found");
                    }

                    // List to keep track of all ids to be updated
                    List<int> idsToUpdate = new List<int> { fileId };

                    // Find all parent directories
                    while (!string.IsNullOrEmpty(filePath))
                    {
                        string parentPath = (Path.GetDirectoryName(filePath.TrimEnd('/').Replace("\\", "/")) ?? "").Replace("\\", "/");
                        if (!parentPath.EndsWith("/"))
                        {
                            parentPath += "/";
                        }
                        string folderName = Path.GetFileName(filePath.TrimEnd('/'));

                        if (string.IsNullOrEmpty(parentPath))
                        {
                            break;
                        }

                        using (var selectParentCmd = new MySqlCommand("SELECT id FROM maxhanna.file_uploads WHERE folder_path = @parentPath AND file_name = @folderName AND is_folder = 1", conn))
                        {
                            selectParentCmd.Parameters.AddWithValue("@parentPath", parentPath);
                            selectParentCmd.Parameters.AddWithValue("@folderName", folderName);

                            using (var reader = await selectParentCmd.ExecuteReaderAsync())
                            {
                                if (await reader.ReadAsync())
                                {
                                    idsToUpdate.Add(reader.GetInt32("id"));
                                    filePath = parentPath;
                                }
                                else
                                {
                                    break;
                                }
                            }
                        }
                    }

                    // Update all relevant records
                    foreach (var id in idsToUpdate)
                    {
                        using (var updateCmd = new MySqlCommand(updateSql, conn))
                        {
                            updateCmd.Parameters.AddWithValue("@user2id", request.User2Id);
                            updateCmd.Parameters.AddWithValue("@fileId", id);
                            await updateCmd.ExecuteNonQueryAsync();
                        }
                    }
                    return Ok();
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db("An error occurred while sharing the file. " + ex.Message, callerId.Value, "FILE", true);
                return StatusCode(500, "An error occurred while sharing the file.");
            }
        }

        [HttpPost("/File/GetUserFavorites/{userId}", Name = "GetUserFavorites")]
        public async Task<IActionResult> GetUserFavorites(int userId)
        {
            try
            {
                using (var connection = new MySqlConnection(_connectionString))
                {
                    await connection.OpenAsync();

                    var command = new MySqlCommand(@"
                    SELECT file_id 
                    FROM file_favourites 
                    WHERE user_id = @user_id",
                    connection);
                    command.Parameters.AddWithValue("@user_id", userId);

                    var favorites = new List<int>();
                    using (var reader = await command.ExecuteReaderAsync())
                    {
                        while (await reader.ReadAsync())
                        {
                            favorites.Add(reader.GetInt32("file_id"));
                        }
                    }

                    return Ok(favorites);
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db($"An error occurred while fetching user favorites. {ex.Message}", userId, "FILE", true);
                return StatusCode(500, "An error occurred while fetching favorites.");
            }
        }

        [HttpPost("/File/ToggleFavorite/", Name = "ToggleFavorite")]
        public async Task<IActionResult> ToggleFavorite([FromBody] FavoriteRequest request)
        {
            int? callerId = await GetAuthenticatedUserIdAsync();
            if (callerId is null) return AccessDenied();
            if (request == null || request.FileId <= 0) return BadRequest("A file id is required.");

            try
            {
                using (var connection = new MySqlConnection(_connectionString))
                {
                    await connection.OpenAsync();

                    // First check if the favorite exists
                    var checkCommand = new MySqlCommand(@"
                    SELECT COUNT(*) 
                    FROM file_favourites 
                    WHERE user_id = @user_id AND file_id = @file_id",
                    connection);
                    checkCommand.Parameters.AddWithValue("@user_id", callerId.Value);
                    checkCommand.Parameters.AddWithValue("@file_id", request.FileId);

                    var exists = Convert.ToInt32(await checkCommand.ExecuteScalarAsync()) > 0;

                    if (exists)
                    {
                        // Remove favorite
                        var deleteCommand = new MySqlCommand(@"
                        DELETE FROM file_favourites 
                        WHERE user_id = @user_id AND file_id = @file_id",
                        connection);
                        deleteCommand.Parameters.AddWithValue("@user_id", callerId.Value);
                        deleteCommand.Parameters.AddWithValue("@file_id", request.FileId);

                        await deleteCommand.ExecuteNonQueryAsync();
                        _ = _log.Db($"Removed file {request.FileId} from favorites for user {callerId.Value}", callerId.Value, "FILE", true);
                        return Ok(new { action = "removed" });
                    }
                    else
                    {
                        // Add favorite
                        var insertCommand = new MySqlCommand(@"
                        INSERT INTO file_favourites (user_id, file_id)
                        VALUES (@user_id, @file_id)",
                        connection);
                        insertCommand.Parameters.AddWithValue("@user_id", callerId.Value);
                        insertCommand.Parameters.AddWithValue("@file_id", request.FileId);

                        await insertCommand.ExecuteNonQueryAsync();
                        _ = _log.Db($"Added file {request.FileId} to favorites for user {callerId.Value}", callerId.Value, "FILE", true);
                        return Ok(new { action = "added" });
                    }
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db($"An error occurred while toggling favorite. {ex.Message}", callerId.Value, "FILE", true);
                return StatusCode(500, "An error occurred while toggling favorite.");
            }
        }


        public async Task<FileEntry?> GetFullFileEntry(
          [FromBody] User? user,
          [FromQuery] string? directory,
          [FromQuery] string? visibility,
          [FromQuery] string? ownership,
          [FromQuery] string? search,
          [FromQuery] int page = 1,
          [FromQuery] int pageSize = 10,
          [FromQuery] int? fileId = null,
          [FromQuery] List<string>? fileType = null,
          [FromQuery] bool showHidden = false,
          [FromQuery] string sortOption = "Latest",
          [FromQuery] bool showFavouritesOnly = false,
          [FromQuery] bool forceSameDirectory = false,
          [FromQuery] bool includeRomMetadata = false,
          [FromQuery] List<string>? actualCore = null,
          [FromQuery] bool? isNSFWAllowed = false,
          bool includeFolders = false
        )
        {
            if (string.IsNullOrEmpty(directory))
            {
                directory = _baseTarget;
            }
            else
            {
                directory = Path.Combine(_baseTarget, WebUtility.UrlDecode(directory));
                if (!directory.EndsWith("/"))
                {
                    directory += "/";
                }
            }

            if (!ValidatePath(directory!))
            {
                _ = _log.Db($"Directory invalid : {directory}", null, "FILE", true);
                return null;
            }
            int totalCount = 0;
            try
            {
                List<FileEntry> fileEntries = new List<FileEntry>();
                List<string> normalizedFileTypes = GetNormalizedTypes(fileType, AcceptedFileTypes);
                List<string> normalizedActualCores = GetNormalizedTypes(actualCore, Cores);
                string combinedTypeCoreCondition = BuildFileTypeAndCoreCondition(normalizedFileTypes, normalizedActualCores, Cores, includeFolders);
                bool nsfwAllowed = isNSFWAllowed ?? false;
                bool isIdMatch = sortOption == "Id Match";
                string fileIdCondition = fileId.HasValue && !isIdMatch ? " AND f.id = @fileId" : "";
                bool isRomSearch = !(actualCore?.Count > 0) || includeRomMetadata;
                string visibilityCondition = string.IsNullOrEmpty(visibility) || visibility.ToLower() == "all" ? "" : visibility.ToLower() == "public" ? " AND f.is_public = 1 " : " AND f.is_public = 0 ";
                string ownershipCondition = string.IsNullOrEmpty(ownership) || ownership.ToLower() == "all" ? "" : ownership.ToLower() == "others" ? " AND f.user_id != @userId " : " AND f.user_id = @userId ";
                string hiddenCondition = "";
                string favouritesCondition = showFavouritesOnly
                  ? " AND f.id IN (SELECT file_id FROM file_favourites WHERE user_id = @userId) "
                  : "";
                string orderBy = GetOrderBy(search, sortOption, isRomSearch, fileId);
                int offset = (page - 1) * pageSize;
                // Access always follows the file's own visibility, also when a
                // file id is given: public files stay reachable by id even when
                // their parent folder is private, private files need a session
                // that owns or shares them.
                string callerVisibilityCondition = BuildCallerVisibilityCondition(user?.Id ?? 0);
                //Console.WriteLine($"DEBUG GetDirectory: combinedTypeCoreCondition: {combinedTypeCoreCondition}, showHidden: {showHidden}, showFavouritesOnly: {showFavouritesOnly}, sortOption: {sortOption}, includeRomMetadata: {includeRomMetadata}, fileId: {(fileId.HasValue ? fileId.Value.ToString() : "null")}");

                using (var connection = new MySqlConnection(_connectionString))
                {
                    connection.Open();
                    hiddenCondition = await GetHiddenCondition(showHidden, hiddenCondition);
                    (string searchCondition, List<MySqlParameter> baseSearchParams) = await GetWhereCondition(search, user, fileId, nsfwAllowed, forceSameDirectory, directory);
                    var countParams = baseSearchParams.Select(p => (MySqlParameter)p.Clone()).ToList();
                    string countCommandSql = $@"
              SELECT COUNT(*)
              FROM maxhanna.file_uploads f     
              {(includeRomMetadata || (actualCore?.Count > 0) ? @" 
              LEFT JOIN maxhanna.rom_igdb_enrichment rigdb ON rigdb.file_id = f.id 
              LEFT JOIN maxhanna.rom_system_overrides rso ON rso.file_id = f.id " : "")}
              WHERE 1=1 
                {((fileId.HasValue && !isIdMatch || !string.IsNullOrWhiteSpace(search)) ? "" : " AND f.folder_path = @folderPath ")}
                {callerVisibilityCondition}
                {searchCondition}
                {combinedTypeCoreCondition}
                {visibilityCondition}
                {ownershipCondition}
                {hiddenCondition}
                {favouritesCondition}
                {fileIdCondition}
            ";
                    //Console.WriteLine($"Count SQL: {countCommandSql}");
                    var countCmd = new MySqlCommand(countCommandSql, connection);

                    countCmd.Parameters.AddWithValue("@folderPath", directory);
                    countCmd.Parameters.AddWithValue("@userId", user?.Id ?? 0);
                    foreach (var p in countParams)
                    {
                        countCmd.Parameters.Add(p);
                    }
                    if (fileId.HasValue && !isIdMatch)
                    {
                        countCmd.Parameters.AddWithValue("@fileId", fileId.Value);
                    }
                    totalCount = Convert.ToInt32(await countCmd.ExecuteScalarAsync());

                    if (fileId.HasValue && !isIdMatch)
                    {
                        page = 1;
                        offset = 0;
                        pageSize = 1;
                    }
                    var extraParameters = baseSearchParams.Select(p => (MySqlParameter)p.Clone()).ToList();
                    string sqlCommand = $@" 
            SELECT
              f.id AS fileId,
              f.file_name,
              f.folder_path,
              f.is_public,
              f.is_folder,
              f.user_id        AS fileUserId, 
              f.shared_with,
              f.shared_with_json,
              f.upload_date,
              f.given_file_name,
              f.description,
              f.last_updated   AS file_data_updated,
              f.last_updated_by_user_id, 
              f.file_type,
              f.file_size,
              f.width,
              f.height,
              f.last_access,
              f.access_count,
              f.notes,
              {(includeRomMetadata || (actualCore?.Count > 0) ? @"   
              rigdb.igdb_game_id        AS romIgdbGameId
              , rigdb.igdb_name           AS romIgdbName
              , rigdb.summary             AS romSummary
              , rigdb.first_release_date  AS romFirstReleaseDateUnix
              , rigdb.total_rating        AS romTotalRating
              , rigdb.total_rating_count  AS romTotalRatingCount
              , rigdb.cover_url           AS romCoverUrl
              , rigdb.screenshots_json    AS romScreenshotsJson
              , rigdb.artworks_json       AS romArtworksJson
              , rigdb.videos_json         AS romVideosJson 
              , rigdb.platforms_json      AS romPlatformsJson
              , rigdb.genres_json         AS romGenresJson
              , rigdb.reset_votes         AS romResetVotes
              , rso.system_core           AS romActualSystem
              ," : "")}
              (SELECT COUNT(*) FROM file_favourites ff WHERE ff.file_id = f.id) AS favourite_count,
              EXISTS(SELECT 1 FROM file_favourites ff2 WHERE ff2.file_id = f.id AND ff2.user_id = @userId) AS is_favourited,
              (SELECT COUNT(*) FROM comments c WHERE c.file_id = f.id) AS comment_count,
              (SELECT AVG(r.rating) FROM ratings r WHERE r.file_id = f.id) AS average_rating,
              (SELECT COUNT(*) FROM ratings r2 WHERE r2.file_id = f.id) AS rating_count,
              (SELECT COUNT(*) FROM reactions r3 WHERE r3.file_id = f.id) AS reaction_count,
              (SELECT COUNT(*) FROM file_topics ft2 WHERE ft2.file_id = f.id) AS topic_count
            FROM maxhanna.file_uploads f
            {(includeRomMetadata || (actualCore?.Count > 0) ? @" 
            LEFT JOIN maxhanna.rom_igdb_enrichment rigdb ON rigdb.file_id = f.id 
            LEFT JOIN maxhanna.rom_system_overrides rso ON rso.file_id = f.id " : "")}
            WHERE 1=1
              {((fileId.HasValue && !isIdMatch || !string.IsNullOrWhiteSpace(search)) ? "" : " AND f.folder_path = @folderPath ")}
              {callerVisibilityCondition}
              {searchCondition}
              {combinedTypeCoreCondition}
              {visibilityCondition}
              {ownershipCondition}
              {hiddenCondition}
              {favouritesCondition}
              {fileIdCondition} 
            {orderBy}

            LIMIT @pageSize OFFSET @offset;";
                    //Console.WriteLine($"fileId {fileId}, offset {offset}, pageSize {pageSize}, page {page}, folder path {directory}. command: " + sqlCommand);
                    var command = new MySqlCommand(sqlCommand, connection);

                    foreach (var param in extraParameters)
                    {
                        command.Parameters.Add(param);
                    }
                    command.Parameters.AddWithValue("@folderPath", directory);
                    command.Parameters.AddWithValue("@userId", user?.Id ?? 0);
                    command.Parameters.AddWithValue("@pageSize", pageSize);
                    command.Parameters.AddWithValue("@offset", offset);
                    if (fileId.HasValue)
                    {
                        command.Parameters.AddWithValue("@fileId", fileId.Value);
                    }
                    var rawNotesByFileId = new Dictionary<int, List<(int UserId, string? Note)>>();
                    using (var reader = command.ExecuteReader())
                    {
                        while (reader.Read())
                        {
                            var fileIdValue = reader.IsDBNull("fileId") ? 0 : reader.GetInt32("fileId");
                            var notesJson = reader.IsDBNull("notes") ? null : reader.GetString("notes");
                            var parsedNotes = ParseRawFileNotes(notesJson);
                            rawNotesByFileId[fileIdValue] = parsedNotes;

                            var fileEntry = new FileEntry
                            {
                                Id = fileIdValue,
                                FileName = reader.IsDBNull("file_name") ? "" : reader.GetString("file_name"),
                                Directory = reader.IsDBNull("folder_path") ? "" : reader.GetString("folder_path"),
                                Visibility = (reader.IsDBNull("is_public") ? true : reader.GetBoolean("is_public")) ? "Public" : "Private",
                                IsFolder = reader.IsDBNull("is_folder") ? false : reader.GetBoolean("is_folder"),
                                User = new User(
                                reader.IsDBNull("fileUserId") ? 0 : reader.GetInt32("fileUserId")
                              ),
                                SharedWith = reader.IsDBNull("shared_with") ? "" : reader.GetString("shared_with"),
                                Date = reader.IsDBNull("upload_date") ? DateTime.Now : reader.GetDateTime("upload_date"),
                                GivenFileName = reader.IsDBNull("given_file_name") ? null : reader.GetString("given_file_name"),
                                LastUpdated = reader.IsDBNull("file_data_updated") ? (DateTime?)null : reader.GetDateTime("file_data_updated"),
                                LastUpdatedUserId = reader.IsDBNull("last_updated_by_user_id") ? 0 : reader.GetInt32("last_updated_by_user_id"),
                                Description = reader.IsDBNull("description") ? null : reader.GetString("description"),
                                LastUpdatedBy = new User(
                                reader.IsDBNull("last_updated_by_user_id") ? 0 : reader.GetInt32("last_updated_by_user_id")
                              ),
                                FileType = reader.IsDBNull("file_type") ? "" : reader.GetString("file_type"),
                                FileSize = reader.IsDBNull("file_size") ? 0 : reader.GetInt32("file_size"),
                                Width = reader.IsDBNull("width") ? null : reader.GetInt32("width"),
                                Height = reader.IsDBNull("height") ? null : reader.GetInt32("height"),
                                LastAccess = reader.IsDBNull("last_access") ? null : reader.GetDateTime("last_access"),
                                AccessCount = reader.IsDBNull("access_count") ? 0 : reader.GetInt32("access_count"),
                                Notes = new List<FileNote>(),
                                NotesCount = parsedNotes.Count,
                                CommentsCount = reader.IsDBNull("comment_count") ? 0 : reader.GetInt32("comment_count"),
                                FavouriteCount = reader.IsDBNull("favourite_count") ? 0 : reader.GetInt32("favourite_count"),
                                IsFavourited = reader.IsDBNull("is_favourited") ? false : reader.GetBoolean("is_favourited"),
                                AverageRating = reader.IsDBNull("average_rating") ? 0 : Convert.ToDouble(reader["average_rating"]),
                                RatingCount = reader.IsDBNull("rating_count") ? 0 : reader.GetInt32("rating_count"),
                                ReactionCount = reader.IsDBNull("reaction_count") ? 0 : reader.GetInt32("reaction_count"),
                                TopicCount = reader.IsDBNull("topic_count") ? 0 : reader.GetInt32("topic_count"),
                                RomMetadata = includeRomMetadata ? new RomMetadata
                                {
                                    IgdbGameId = reader.IsDBNull("romIgdbGameId") ? (int?)null : reader.GetInt32("romIgdbGameId"),
                                    IgdbName = reader.IsDBNull("romIgdbName") ? null : reader.GetString("romIgdbName"),
                                    Summary = reader.IsDBNull("romSummary") ? null : reader.GetString("romSummary"),

                                    // ✅ BIGINT unix seconds safe read
                                    FirstReleaseDateUnix = reader.IsDBNull("romFirstReleaseDateUnix")
                                  ? (long?)null
                                  : reader.GetInt64("romFirstReleaseDateUnix"),

                                    TotalRating = reader.IsDBNull("romTotalRating") ? (double?)null : Convert.ToDouble(reader["romTotalRating"]),
                                    TotalRatingCount = reader.IsDBNull("romTotalRatingCount") ? (int?)null : reader.GetInt32("romTotalRatingCount"),

                                    CoverUrl = reader.IsDBNull("romCoverUrl") ? null : reader.GetString("romCoverUrl"),
                                    ScreenshotsJson = reader.IsDBNull("romScreenshotsJson") ? null : reader.GetString("romScreenshotsJson"),
                                    ArtworksJson = reader.IsDBNull("romArtworksJson") ? null : reader.GetString("romArtworksJson"),
                                    VideosJson = reader.IsDBNull("romVideosJson") ? null : reader.GetString("romVideosJson"),
                                    PlatformsJson = reader.IsDBNull("romPlatformsJson") ? null : reader.GetString("romPlatformsJson"),
                                    GenresJson = reader.IsDBNull("romGenresJson") ? null : reader.GetString("romGenresJson"),
                                    ResetVotes = reader.IsDBNull("romResetVotes") ? (int?)0 : reader.GetInt32("romResetVotes"),
                                    ActualSystem = reader.IsDBNull("romActualSystem") ? null : reader.GetString("romActualSystem"),
                                }
                              : null
                            };

                            fileEntries.Add(fileEntry);
                        }
                    }

                    await PopulateFileEntryNotesAsync(fileEntries, rawNotesByFileId, connection);


                    //_ = _log.Db($"DEBUG GetDirectory: userId={user?.Id}, fileId={fileId}, hiddenCondition={(string.IsNullOrWhiteSpace(hiddenCondition) ? "OFF" : "ON")}", user?.Id ?? 0, "FILE", true);
                    return fileEntries.FirstOrDefault();
                }
            }
            catch (Exception ex)
            {
                _ = _log.Db($"error:{ex}", null, "FILE", true);
                return null;
            }
        }

        private static FileComment? FindCommentInFileEntries(List<FileEntry> fileEntries, int commentId)
        {
            foreach (var fe in fileEntries)
            {
                var found = FindCommentRecursive(fe.FileComments, commentId);
                if (found != null) return found;
            }
            return null;
        }

        private static FileComment? FindCommentRecursive(List<FileComment>? comments, int commentId)
        {
            if (comments == null) return null;
            foreach (var c in comments)
            {
                if (c.Id == commentId) return c;
                var child = FindCommentRecursive(c.Comments, commentId);
                if (child != null) return child;
            }
            return null;
        }

        private async Task UpdateFilePathInDatabase(string oldFilePath, string newFilePath)
        {

            using (var connection = new MySqlConnection(_connectionString))
            {
                await connection.OpenAsync();

                // Ensure folder paths are standardized (replace backslashes with forward slashes)
                string oldFolderPath = (Path.GetDirectoryName(oldFilePath) ?? "").Replace("\\", "/");
                if (!oldFolderPath.EndsWith("/"))
                {
                    oldFolderPath += "/";
                }
                string newFolderPath = (Path.GetDirectoryName(newFilePath) ?? "").Replace("\\", "/");
                if (!newFolderPath.EndsWith("/"))
                {
                    newFolderPath += "/";
                }
                string fileName = Path.GetFileName(oldFilePath);

                _ = _log.Db($"Update FilePath in database: oldFolderPath: {oldFolderPath}; newFolderPath: {newFolderPath}; fileName: {fileName}", null, "FILE", true);

                var command = new MySqlCommand(
                    "UPDATE maxhanna.file_uploads SET folder_path = @newFolderPath WHERE folder_path = @oldFolderPath AND file_name = @fileName", connection);
                command.Parameters.AddWithValue("@newFolderPath", newFolderPath);
                command.Parameters.AddWithValue("@oldFolderPath", oldFolderPath);
                command.Parameters.AddWithValue("@fileName", fileName);

                await command.ExecuteNonQueryAsync();
            }
        }

        private async Task UpdateDirectoryPathInDatabase(string oldDirectoryPath, string newDirectoryPath)
        {
            using (var connection = new MySqlConnection(_connectionString))
            {
                await connection.OpenAsync();

                // Ensure folder paths are standardized (replace backslashes with forward slashes)
                string standardizedOldPath = Path.GetDirectoryName(oldDirectoryPath)!.Replace("\\", "/");
                if (!standardizedOldPath.EndsWith("/"))
                {
                    standardizedOldPath += "/";
                }

                string standardizedNewPath = newDirectoryPath.Replace("\\", "/");
                if (!standardizedNewPath.EndsWith("/"))
                {
                    standardizedNewPath += "/";
                }

                // Update paths for all files within the directory
                var command = new MySqlCommand(
                    "UPDATE maxhanna.file_uploads SET folder_path = REPLACE(folder_path, @standardOldFolderPath, @newFolderPath) " +
                    "WHERE folder_path LIKE CONCAT(@oldFolderPath, '%')", connection);
                command.Parameters.AddWithValue("@standardOldFolderPath", standardizedOldPath);
                command.Parameters.AddWithValue("@oldFolderPath", oldDirectoryPath);
                command.Parameters.AddWithValue("@newFolderPath", standardizedNewPath);

                await command.ExecuteNonQueryAsync();

                string fileName = Path.GetFileName(oldDirectoryPath)!;
                _ = _log.Db($"UpdateDirectoryPathInDatabase: standardizedOldPath: {standardizedOldPath}; standardizedNewPath: {standardizedNewPath}; fileName: {fileName}", null, "FILE", true);

                command = new MySqlCommand(
                   "UPDATE maxhanna.file_uploads SET folder_path = @newFolderPath " +
                   "WHERE folder_path  = @oldFolderPath AND file_name = @fileName;", connection);
                command.Parameters.AddWithValue("@oldFolderPath", standardizedOldPath);
                command.Parameters.AddWithValue("@newFolderPath", standardizedNewPath);
                command.Parameters.AddWithValue("@fileName", fileName);

                await command.ExecuteNonQueryAsync();
            }
        }

        [HttpPost("/File/Batch/", Name = "ExecuteBatch")]
        public IActionResult ExecuteBatch([FromBody] User user, [FromQuery] string? inputFile)
        {
            string result = "";
            try
            {
                Process p = new Process();
                p.StartInfo.UseShellExecute = false;
                p.StartInfo.RedirectStandardOutput = true;
                p.StartInfo.FileName = _baseTarget + "hello_world.bat";
                p.Start();
                result = p.StandardOutput.ReadToEnd();
                p.WaitForExit();
            }
            catch (Exception ex)
            {
                _ = _log.Db("An error occurred while executing BAT file. " + ex.Message, null, "FILE", true);
                return StatusCode(500, "An error occurred while executing BAT file.");
            }
            return Ok(result);
        }
        public static async Task<(int? width, int? height, int? duration)> GetMediaInfo(string filePath)
        {
            var mediaInfo = await FFmpeg.GetMediaInfo(filePath);
            var videoStream = mediaInfo.VideoStreams?.FirstOrDefault();
            var audioStream = mediaInfo.AudioStreams?.FirstOrDefault();

            int? width = videoStream?.Width;
            int? height = videoStream?.Height;
            int? duration = (int?)mediaInfo.Duration.TotalSeconds;

            return (width, height, duration);
        }
        private async Task AppendToSitemapAsync(FileEntry fileEntry)
        {
            // A sitemap is a public list: a private upload or folder never
            // belongs in it. Visibility changes go through SyncFileSitemapAsync,
            // which also removes a file that was public before.
            if (fileEntry.IsFolder || !string.Equals(fileEntry.Visibility, "Public", StringComparison.OrdinalIgnoreCase))
            {
                return;
            }

            var isVideo = IsVideoFileFromExtensionString(fileEntry.FileType);
            var inMemeFolder = InUploadFolder(fileEntry.Directory, "Meme");
            var inBookFolder = InUploadFolder(fileEntry.Directory, "Books")
                && BookSitemapExtensions.Contains((fileEntry.FileType ?? "").TrimStart('.'));
            var category = inMemeFolder ? SitemapCategory.Memes
                : inBookFolder ? SitemapCategory.Books
                : SitemapCategory.Media;
            var fileUrl = inMemeFolder ? $"{SitemapService.BaseUrl}/Memes/{fileEntry.Id}"
                : inBookFolder ? $"{SitemapService.BaseUrl}/Books/{fileEntry.Id}"
                : isVideo ? $"{SitemapService.BaseUrl}/Media/{fileEntry.Id}"
                : $"{SitemapService.BaseUrl}/File/{fileEntry.Id}";
            var title = string.IsNullOrWhiteSpace(fileEntry.GivenFileName)
                ? fileEntry.FileName ?? $"File {fileEntry.Id}"
                : fileEntry.GivenFileName;

            string lastMod = DateTime.UtcNow.ToString("yyyy-MM-dd");
            XNamespace ns = SitemapService.Ns;
            XNamespace videoNs = SitemapService.VideoNs;

            var urlElement = new XElement(ns + "url",
                new XElement(ns + "loc", fileUrl),
                new XElement(ns + "lastmod", lastMod),
                new XElement(ns + "changefreq", "daily"),
                new XElement(ns + "priority", "0.8")
            );

            if (isVideo)
            {
                var videoElement = new XElement(videoNs + "video",
                    new XElement(videoNs + "title", title),
                    new XElement(videoNs + "description", $"Video: {title}"),
                    new XElement(videoNs + "content_loc", GetVideoContentLoc(fileEntry.Directory, fileEntry.FileName)),
                    new XElement(videoNs + "duration", fileEntry.Duration ?? 0),
                    new XElement(videoNs + "publication_date", DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssK")),
                    new XElement(videoNs + "family_friendly", "yes"),
                    new XElement(videoNs + "thumbnail_loc", _logo)
                );

                urlElement.Add(videoElement);
            }

            await _sitemap.UpsertAsync(category, urlElement);
        }

        /// <summary>
        /// Re-reads one file and writes the matching sitemap entry. Used after a
        /// visibility or title change, when the request no longer carries the
        /// folder and extension needed to choose the category.
        /// </summary>
        private async Task SyncFileSitemapAsync(int fileId)
        {
            try
            {
                FileEntry? entry = null;
                using (var conn = new MySqlConnection(_connectionString))
                {
                    await conn.OpenAsync();
                    using var cmd = new MySqlCommand(@"
                        SELECT is_public, is_folder, folder_path, file_name, file_type,
                               given_file_name, description, duration
                        FROM maxhanna.file_uploads
                        WHERE id = @id
                        LIMIT 1", conn);
                    cmd.Parameters.AddWithValue("@id", fileId);
                    using var reader = await cmd.ExecuteReaderAsync();
                    if (await reader.ReadAsync())
                    {
                        entry = new FileEntry
                        {
                            Id = fileId,
                            IsFolder = !reader.IsDBNull(reader.GetOrdinal("is_folder"))
                                && reader.GetBoolean("is_folder"),
                            Visibility = !reader.IsDBNull(reader.GetOrdinal("is_public"))
                                && reader.GetBoolean("is_public") ? "Public" : "Private",
                            Directory = reader.IsDBNull(reader.GetOrdinal("folder_path"))
                                ? null : reader.GetString("folder_path"),
                            FileName = reader.IsDBNull(reader.GetOrdinal("file_name"))
                                ? null : reader.GetString("file_name"),
                            FileType = reader.IsDBNull(reader.GetOrdinal("file_type"))
                                ? null : reader.GetString("file_type"),
                            GivenFileName = reader.IsDBNull(reader.GetOrdinal("given_file_name"))
                                ? null : reader.GetString("given_file_name"),
                            Description = reader.IsDBNull(reader.GetOrdinal("description"))
                                ? null : reader.GetString("description"),
                            Duration = reader.IsDBNull(reader.GetOrdinal("duration"))
                                ? null : reader.GetInt32("duration"),
                        };
                    }
                }

                if (entry is null || entry.IsFolder
                    || !string.Equals(entry.Visibility, "Public", StringComparison.OrdinalIgnoreCase))
                {
                    await RemoveFromSitemapAsync(fileId);
                    return;
                }
                await AppendToSitemapAsync(entry);
            }
            catch (Exception ex)
            {
                _ = _log.Db($"File sitemap sync failed for {fileId}: {ex.Message}", null, "FILE", true);
            }
        }

        private static bool InUploadFolder(string? folder, string name)
        {
            var path = (folder ?? "").Replace('\\', '/').TrimEnd('/');
            return path.EndsWith("/" + name, StringComparison.OrdinalIgnoreCase)
                || path.Contains("/" + name + "/", StringComparison.OrdinalIgnoreCase);
        }

        private static IEnumerable<string> FileSitemapUrls(int id)
        {
            yield return $"{SitemapService.BaseUrl}/File/{id}";
            yield return $"{SitemapService.BaseUrl}/Media/{id}";
            yield return $"{SitemapService.BaseUrl}/Memes/{id}";
            yield return $"{SitemapService.BaseUrl}/Books/{id}";
        }

        private async Task RemoveFromSitemapAsync(int targetId)
        {
            _ = _log.Db($"Removing file {targetId} from sitemaps.", null, "FILE", true);
            foreach (var url in FileSitemapUrls(targetId))
            {
                await _sitemap.RemoveAsync(SitemapCategory.Media, url);
                await _sitemap.RemoveAsync(SitemapCategory.Memes, url);
                await _sitemap.RemoveAsync(SitemapCategory.Books, url);
            }
        }

        private string GetVideoContentLoc(string? directory, string? fileName)
        {
            if (string.IsNullOrEmpty(directory) || string.IsNullOrEmpty(fileName))
            {
                return _logo;
            }

            string basePath = "E:/Dev/maxhanna/maxhanna.client/src/assets/";
            string relativePath = directory.Replace(basePath, "").TrimStart(Path.DirectorySeparatorChar);


            // Combine the relative path with the file name and return the full URL
            return $"https://bughosted.com/assets/{Path.Combine(relativePath, fileName).Replace(Path.DirectorySeparatorChar, '/')}";
        }
        // Returns a single SQL condition string for file type and core filters
        private static string BuildFileTypeAndCoreCondition(List<string> normalizedFileTypes, List<string> normalizedActualCores, HashSet<string> cores, bool includeFolders = false)
        {
            if (!normalizedFileTypes.Any() && !normalizedActualCores.Any())
                return string.Empty;

            string fileTypeCondition = string.Empty;
            string actualSystemCondition = string.Empty;

            if (normalizedFileTypes.Any())
            {
                var sanitized = normalizedFileTypes.Select(ft => "'" + (ft ?? string.Empty).ToLower().Replace("'", "''") + "'").ToArray();
                var replaced = string.Join(",", sanitized);
                // Folders carry no file_type, so a type filter would hide them
                // entirely — includeFolders lets book-style views keep folders
                // navigable while still filtering the files themselves.
                fileTypeCondition = includeFolders
                  ? $" AND (LOWER(f.file_type) IN ({replaced}) OR f.is_folder = 1) "
                  : $" AND LOWER(f.file_type) IN ({replaced}) ";
            }

            if (normalizedActualCores.Any())
            {
                var sanitized = normalizedActualCores.Select(
                  asys => "'" + (asys ?? string.Empty).ToLower().Replace("'", "''") + "'"
                ).Where(s => !string.IsNullOrEmpty(s)).ToArray();
                if (sanitized.Length > 0)
                {
                    var replaced = string.Join(",", sanitized);
                    actualSystemCondition = $" AND LOWER(rso.system_core) IN ({replaced}) ";
                }
            }
            return fileTypeCondition + actualSystemCondition;
        }
        private void MoveDirectory(string sourceDirectory, string destinationDirectory)
        {
            string directoryName = new DirectoryInfo(sourceDirectory).Name;
            string newDirectoryPath = Path.Combine(destinationDirectory, directoryName);
            Directory.Move(sourceDirectory, newDirectoryPath);
        }
        protected virtual bool CanMoveFile(string from, int userId)
        {
            const string sql = @"
				SELECT 1 
				FROM maxhanna.file_uploads 
				WHERE folder_path = @folderPath AND user_id = @userId 
				LIMIT 1";

            using var conn = new MySqlConnection(_config.GetValue<string>("ConnectionStrings:maxhanna"));
            conn.Open();

            using var cmd = new MySqlCommand(sql, conn);
            cmd.Parameters.AddWithValue("@folderPath", from);
            cmd.Parameters.AddWithValue("@userId", userId);

            using var reader = cmd.ExecuteReader();
            return reader.Read();
        }

        protected bool TryResolveUploadDirectory(string? folderPath, out string uploadDirectory)
        {
            uploadDirectory = string.Empty;
            var root = Path.GetFullPath(_baseTarget).Replace("\\", "/").TrimEnd('/') + "/";
            string decoded;
            try
            {
                decoded = WebUtility.UrlDecode(folderPath ?? string.Empty).Replace("\\", "/");
                // Decode a second time so double-encoded traversal is rejected too.
                decoded = WebUtility.UrlDecode(decoded).Replace("\\", "/");
            }
            catch
            {
                return false;
            }

            if (decoded.Contains('\0') || decoded.Any(char.IsControl)) return false;
            var relative = decoded.TrimStart('/');
            var segments = relative.Split('/', StringSplitOptions.RemoveEmptyEntries);
            if (segments.Any(segment => segment == "." || segment == ".." || segment.StartsWith('.'))) return false;

            string combined;
            try
            {
                combined = Path.GetFullPath(Path.Combine(root, relative)).Replace("\\", "/");
            }
            catch
            {
                return false;
            }
            if (!combined.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return false;

            uploadDirectory = combined.TrimEnd('/') + "/";
            return true;
        }

        protected bool TryResolveUploadFilePath(string uploadDirectory, string? fileName, out string fullPath)
        {
            fullPath = string.Empty;
            if (!TryGetSafeUploadFileName(fileName, out var safeFileName)) return false;
            var root = Path.GetFullPath(_baseTarget).Replace("\\", "/").TrimEnd('/') + "/";
            try
            {
                var normalizedDirectory = Path.GetFullPath(uploadDirectory).Replace("\\", "/").TrimEnd('/') + "/";
                if (!normalizedDirectory.StartsWith(root, StringComparison.OrdinalIgnoreCase)) return false;
                var combined = Path.GetFullPath(Path.Combine(normalizedDirectory, safeFileName)).Replace("\\", "/");
                if (!combined.StartsWith(normalizedDirectory, StringComparison.OrdinalIgnoreCase)) return false;
                if (!IsWithinUploadRoot(combined)) return false;
                fullPath = combined;
                return true;
            }
            catch
            {
                return false;
            }
        }

        protected static bool IsAllowedUploadExtension(string? fileName)
        {
            if (string.IsNullOrWhiteSpace(fileName)) return false;
            var extension = Path.GetExtension(fileName);
            if (string.IsNullOrWhiteSpace(extension) || extension.Length <= 1) return false;
            return AllowedUploadExtensions.Contains(extension[1..]);
        }

        protected static bool TryGetSafeUploadFileName(string? fileName, out string safeFileName)
        {
            safeFileName = string.Empty;
            if (string.IsNullOrWhiteSpace(fileName)) return false;
            var normalized = fileName.Replace("\\", "/").Trim();
            if (normalized.Contains('/') || normalized.Contains('\0') || normalized == "." || normalized == "..")
                return false;
            if (normalized.Any(char.IsControl)) return false;
            if (normalized.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0) return false;
            if (normalized.StartsWith('.') || normalized.EndsWith('.') || normalized.EndsWith(' ')) return false;
            if (normalized.Length > 255) return false;

            var stem = Path.GetFileNameWithoutExtension(normalized).ToUpperInvariant();
            if (stem == "CON" || stem == "PRN" || stem == "AUX" || stem == "NUL" ||
                (stem.Length == 4 && (stem.StartsWith("COM") || stem.StartsWith("LPT")) &&
                 stem[3] >= '1' && stem[3] <= '9'))
                return false;

            safeFileName = normalized;
            return true;
        }

        private bool TryResolvePublicUploadPath(string? rawFilePath, out string fullPath, out string folderPath, out string fileName)
        {
            fullPath = folderPath = fileName = string.Empty;
            if (string.IsNullOrWhiteSpace(rawFilePath)) return false;

            string decoded;
            try
            {
                decoded = WebUtility.UrlDecode(rawFilePath).Replace("\\", "/").TrimStart('/');
            }
            catch
            {
                return false;
            }

            if (decoded.Contains('\0')) return false;
            var segments = decoded.Split('/', StringSplitOptions.RemoveEmptyEntries);
            if (segments.Length == 0) return false;
            foreach (var segment in segments)
            {
                if (segment == "." || segment == ".." || segment.StartsWith('.')) return false;
                if (segment.Equals("Users", StringComparison.OrdinalIgnoreCase)) return false;
                if (segment.Equals("RomSaveFiles", StringComparison.OrdinalIgnoreCase)) return false;
            }

            var root = Path.GetFullPath(_baseTarget).Replace("\\", "/").TrimEnd('/') + "/";
            var normalized = Path.GetFullPath(Path.Combine(root, decoded)).Replace("\\", "/");
            if (!normalized.StartsWith(root, StringComparison.OrdinalIgnoreCase) || normalized.Length <= root.Length)
                return false;

            int lastSlash = normalized.LastIndexOf('/');
            fullPath = normalized;
            folderPath = normalized.Substring(0, lastSlash + 1);
            fileName = normalized.Substring(lastSlash + 1);
            return true;
        }

        [HttpGet("/File/GetPublicFile/{**filePath}")]
        public async Task<IActionResult> GetPublicFile(string? filePath)
        {
            if (!TryResolvePublicUploadPath(filePath, out var fullPath, out var folderPath, out var fileName))
                return NotFound();

            try
            {
                await using var connection = new MySqlConnection(_connectionString);
                await connection.OpenAsync();
                await using var command = new MySqlCommand(@"
                    SELECT file_name
                    FROM maxhanna.file_uploads
                    WHERE file_name = @FileName
                      AND (REPLACE(folder_path, CHAR(92), '/') = @FolderPath
                           OR REPLACE(folder_path, CHAR(92), '/') = @FolderPathNoSlash)
                      AND is_public = 1
                      AND is_folder = 0
                    LIMIT 1", connection);
                command.Parameters.AddWithValue("@FileName", fileName);
                command.Parameters.AddWithValue("@FolderPath", folderPath);
                command.Parameters.AddWithValue("@FolderPathNoSlash", folderPath.TrimEnd('/'));
                if (await command.ExecuteScalarAsync() is null)
                    return NotFound();

                if (!System.IO.File.Exists(fullPath))
                    return NotFound();

                string contentType = GetContentType(Path.GetExtension(fullPath));
                return PhysicalFile(fullPath, contentType, fileName, enableRangeProcessing: true);
            }
            catch (Exception ex)
            {
                _ = _log.Db("An error occurred while serving public file: " + ex.Message, null, "FILE", true);
                return StatusCode(500, "An error occurred while serving the file.");
            }
        }

        private bool ValidatePath(string directory, bool forDelete = false)
        {
            if (!directory.Contains(_baseTarget))
            {
                _ = _log.Db($"{directory} Must be within {_baseTarget}", null, "FILE", true);
                return false;
            }
            else if (forDelete && (directory.Equals(_baseTarget + "Users") || directory.Equals(_baseTarget + "Roms")
                || directory.Equals(_baseTarget + "Meme") || directory.Equals(_baseTarget + "Nexus")
                || directory.Equals(_baseTarget + "Array") || directory.Equals(_baseTarget + "BugHosted")
                || directory.Equals(_baseTarget + "Files") || directory.Equals(_baseTarget + "Pictures")
                || directory.Equals(_baseTarget + "Videos")))
            {
                _ = _log.Db($"Cannot delete {directory}!", null, "FILE", true);
                return false;
            }
            else
            {
                return true;
            }
        }

        private string GetContentType(string fileExtension)
        {
            switch (fileExtension.ToLower())
            {
                case ".pdf":
                    return "application/pdf";
                case ".txt":
                    return "text/plain";
                case ".jpg":
                case ".jpeg":
                    return "image/jpeg";
                case ".png":
                    return "image/png";
                default:
                    return "application/octet-stream";
            }
        }

        private int CountJsonArrayItems(string? json)
        {
            if (string.IsNullOrWhiteSpace(json)) return 0;
            try
            {
                var arr = Newtonsoft.Json.Linq.JArray.Parse(json);
                return arr.Count;
            }
            catch { return 0; }
        }

        private List<(int UserId, string? Note)> ParseRawFileNotes(string? notesJson)
        {
            var result = new List<(int UserId, string? Note)>();
            if (string.IsNullOrWhiteSpace(notesJson)) return result;
            try
            {
                var arr = Newtonsoft.Json.Linq.JArray.Parse(notesJson);
                foreach (var item in arr)
                {
                    int userId = (int)(item["userId"] ?? 0);
                    string? note = (string?)item["note"];
                    result.Add((userId, note));
                }
            }
            catch { }
            return result;
        }


        private async Task PopulateFileEntryNotesAsync(
          List<FileEntry> fileEntries,
          Dictionary<int, List<(int UserId, string? Note)>> rawNotesByFileId,
          MySqlConnection connection)
        {
            if (fileEntries.Count == 0) return;


            foreach (var fileEntry in fileEntries)
            {
                if (!rawNotesByFileId.TryGetValue(fileEntry.Id, out var rawNotes) || rawNotes.Count == 0)
                {
                    fileEntry.Notes = new List<FileNote>();
                    fileEntry.NotesCount = 0;
                    continue;
                }

                fileEntry.Notes = rawNotes
                  .Select(r => new FileNote(new User(r.UserId), r.Note))
                  .ToList();
                fileEntry.NotesCount = fileEntry.Notes.Count;
            }
        }

        [HttpPost("/File/GetFileNotes", Name = "GetFileNotes")]
        public async Task<IActionResult> GetFileNotes([FromBody] int fileId)
        {
            try
            {
                using var connection = new MySqlConnection(_connectionString);
                await connection.OpenAsync();

                var command = new MySqlCommand(
                  "SELECT notes FROM maxhanna.file_uploads WHERE id = @fileId", connection);
                command.Parameters.AddWithValue("@fileId", fileId);

                var notesJson = (await command.ExecuteScalarAsync()) as string;
                var rawNotesByFileId = new Dictionary<int, List<(int UserId, string? Note)>>
                {
                    [fileId] = ParseRawFileNotes(notesJson)
                };

                var entry = new FileEntry { Id = fileId, Notes = new List<FileNote>(), NotesCount = 0 };
                await PopulateFileEntryNotesAsync(new List<FileEntry> { entry }, rawNotesByFileId, connection);
                return Ok(entry.Notes ?? new List<FileNote>());
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error fetching file notes: {ex.Message}", null, "FILE", true);
                return StatusCode(500, "An error occurred while fetching file notes.");
            }
        }

        [HttpPost("/File/GetFileReactions", Name = "GetFileReactions")]
        public async Task<IActionResult> GetFileReactionsForFile([FromBody] int fileId)
        {
            try
            {
                using var connection = new MySqlConnection(_connectionString);
                await connection.OpenAsync();

                var cmd = new MySqlCommand(@"
          SELECT r.id, r.file_id, r.user_id, r.type, r.timestamp
          FROM reactions r
          WHERE r.file_id = @fileId", connection);
                cmd.Parameters.AddWithValue("@fileId", fileId);

                var reactions = new List<Reaction>();
                using var reader = await cmd.ExecuteReaderAsync();
                while (await reader.ReadAsync())
                {
                    reactions.Add(new Reaction
                    {
                        Id = reader.GetInt32("id"),
                        FileId = fileId,
                        User = new User(reader.IsDBNull("user_id") ? 0 : reader.GetInt32("user_id")),
                        Type = reader.IsDBNull("type") ? "" : reader.GetString("type"),
                        Timestamp = reader.IsDBNull("timestamp") ? DateTime.MinValue : reader.GetDateTime("timestamp"),
                    });
                }
                return Ok(reactions);
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error fetching file reactions: {ex.Message}", null, "FILE", true);
                return StatusCode(500, "An error occurred while fetching file reactions.");
            }
        }

        [HttpGet("/File/GetCommentCount", Name = "GetFileCommentCount")]
        public async Task<IActionResult> GetFileCommentCount([FromQuery] int fileId)
        {
            try
            {
                using var connection = new MySqlConnection(_connectionString);
                await connection.OpenAsync();

                var cmd = new MySqlCommand(@"SELECT COUNT(*) FROM comments WHERE file_id = @fileId", connection);
                cmd.Parameters.AddWithValue("@fileId", fileId);
                var count = Convert.ToInt32(await cmd.ExecuteScalarAsync());
                return Ok(new { count });
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error fetching comment count: {ex.Message}", null, "FILE", true);
                return StatusCode(500, "An error occurred while fetching comment count.");
            }
        }

        [HttpPost("/File/GetFileTopics", Name = "GetFileTopics")]
        public async Task<IActionResult> GetFileTopicsForFile([FromBody] int fileId)
        {
            try
            {
                using var connection = new MySqlConnection(_connectionString);
                await connection.OpenAsync();

                var cmd = new MySqlCommand(@"
          SELECT ft.topic_id, t.topic
          FROM file_topics ft
          LEFT JOIN topics t ON t.id = ft.topic_id
          WHERE ft.file_id = @fileId", connection);
                cmd.Parameters.AddWithValue("@fileId", fileId);

                var topics = new List<Topic>();
                using var reader = await cmd.ExecuteReaderAsync();
                while (await reader.ReadAsync())
                {
                    topics.Add(new Topic(
                      reader.GetInt32("topic_id"),
                      reader.IsDBNull("topic") ? "" : reader.GetString("topic")
                    ));
                }
                return Ok(topics);
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error fetching file topics: {ex.Message}", null, "FILE", true);
                return StatusCode(500, "An error occurred while fetching file topics.");
            }
        }

        [HttpPost("/File/AddFileNote", Name = "AddFileNote")]
        public async Task<IActionResult> AddFileNote([FromBody] AddFileNoteRequest request)
        {
            int? callerId = await GetAuthenticatedUserIdAsync();
            if (callerId is null) return AccessDenied();
            if (request == null || request.FileId <= 0) return BadRequest("A file id is required.");

            var visibility = await GetFileVisibilityAsync(_connectionString, request.FileId, callerId.Value);
            if (!visibility.Found) return NotFound("File not found.");
            if (!visibility.CanView)
                return StatusCode(StatusCodes.Status403Forbidden, new { error = "You do not have permission to access this file." });

            try
            {
                using var connection = new MySqlConnection(_connectionString);
                await connection.OpenAsync();

                // Read existing notes
                var readCmd = new MySqlCommand(
                  "SELECT notes FROM maxhanna.file_uploads WHERE id = @fileId", connection);
                readCmd.Parameters.AddWithValue("@fileId", request.FileId);
                var existingJson = (await readCmd.ExecuteScalarAsync()) as string;

                var notes = string.IsNullOrWhiteSpace(existingJson)
                  ? new Newtonsoft.Json.Linq.JArray()
                  : Newtonsoft.Json.Linq.JArray.Parse(existingJson);

                // Remove any existing note from this user (one note per user)
                var toRemove = notes
                  .Where(n => (int)(n["userId"] ?? 0) == callerId.Value)
                  .ToList();
                foreach (var item in toRemove) item.Remove();

                // Add the new note
                if (!string.IsNullOrWhiteSpace(request.Note))
                {
                    notes.Add(new Newtonsoft.Json.Linq.JObject
                    {
                        ["userId"] = callerId.Value,
                        ["note"] = request.Note
                    });
                }

                // Save back
                var updateCmd = new MySqlCommand(@"
          UPDATE maxhanna.file_uploads
          SET notes = @notes
          WHERE id = @fileId", connection);
                updateCmd.Parameters.AddWithValue("@notes", notes.Count > 0 ? notes.ToString(Newtonsoft.Json.Formatting.None) : (object)DBNull.Value);
                updateCmd.Parameters.AddWithValue("@fileId", request.FileId);
                await updateCmd.ExecuteNonQueryAsync();

                return Ok("Note saved successfully.");
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error adding file note: {ex.Message}", callerId.Value, "FILE", true);
                return StatusCode(500, "An error occurred while saving the note.");
            }
        }

        [HttpPost("/File/DeleteFileNote", Name = "DeleteFileNote")]
        public async Task<IActionResult> DeleteFileNote([FromBody] DeleteFileNoteRequest request)
        {
            int? callerId = await GetAuthenticatedUserIdAsync();
            if (callerId is null) return AccessDenied();
            if (request == null || request.FileId <= 0) return BadRequest("A file id is required.");

            var ownership = await GetFileOwnershipAsync(_connectionString, request.FileId);
            if (!ownership.Found) return NotFound("File not found.");
            int targetUserId = request.TargetUserId > 0 ? request.TargetUserId : callerId.Value;
            if (targetUserId != callerId.Value && ownership.OwnerId != callerId.Value)
                return StatusCode(StatusCodes.Status403Forbidden, new { error = "You do not have permission to delete this note." });

            try
            {
                using var connection = new MySqlConnection(_connectionString);
                await connection.OpenAsync();

                var readCmd = new MySqlCommand(
                  "SELECT notes FROM maxhanna.file_uploads WHERE id = @fileId", connection);
                readCmd.Parameters.AddWithValue("@fileId", request.FileId);
                var existingJson = (await readCmd.ExecuteScalarAsync()) as string;

                if (string.IsNullOrWhiteSpace(existingJson))
                    return Ok("No notes to delete.");

                var notes = Newtonsoft.Json.Linq.JArray.Parse(existingJson);

                var toRemove = notes
                  .Where(n => (int)(n["userId"] ?? 0) == targetUserId)
                  .ToList();
                foreach (var item in toRemove) item.Remove();

                var updateCmd = new MySqlCommand(@"
          UPDATE maxhanna.file_uploads
          SET notes = @notes
          WHERE id = @fileId", connection);
                updateCmd.Parameters.AddWithValue("@notes", notes.Count > 0 ? notes.ToString(Newtonsoft.Json.Formatting.None) : (object)DBNull.Value);
                updateCmd.Parameters.AddWithValue("@fileId", request.FileId);
                await updateCmd.ExecuteNonQueryAsync();

                return Ok("Note deleted successfully.");
            }
            catch (Exception ex)
            {
                _ = _log.Db($"Error deleting file note: {ex.Message}", callerId.Value, "FILE", true);
                return StatusCode(500, "An error occurred while deleting the note.");
            }
        }
    }
}

public class FileEntryRequest
{
    public int FileId { get; set; }
    public bool? IncludeRomMetadata { get; set; }
}