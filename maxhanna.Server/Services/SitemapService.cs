using System.Xml.Linq;
using MySqlConnector;

/// <summary>The sitemap file a URL belongs in.</summary>
public enum SitemapCategory
{
  Latest,
  Pages,
  Media,
  Social,
  Memes,
  Recipes,
  News,
  NewsArticles,
  Books,
  Music,
  Movies,
  Planter,
  Top100,
  Users,
  Chats,
}

/// <summary>
/// Owns the sitemap index and its category sitemaps. Existing URLs in the old
/// single sitemap are split once, then every writer adds or removes only the
/// matching category file. Every change also updates the latest-entries file.
/// </summary>
public sealed class SitemapService
{
  public const string BaseUrl = "https://bughosted.com";
  public const int LatestLimit = 5000;
  public const int MediaPageLimit = 45000;

  public static readonly XNamespace Ns = "http://www.sitemaps.org/schemas/sitemap/0.9";
  public static readonly XNamespace VideoNs = "http://www.google.com/schemas/sitemap-video/1.1";
  public static readonly XNamespace ImageNs = "http://www.google.com/schemas/sitemap-image/1.1";
  public static readonly XNamespace SocialNs = "https://bughosted.com/schemas/sitemap-social/1.0";

  private static readonly SitemapCategory[] IndexOrder =
  {
    SitemapCategory.Latest,
    SitemapCategory.Pages,
    SitemapCategory.Media,
    SitemapCategory.Memes,
    SitemapCategory.Recipes,
    SitemapCategory.News,
    SitemapCategory.NewsArticles,
    SitemapCategory.Books,
    SitemapCategory.Music,
    SitemapCategory.Movies,
    SitemapCategory.Planter,
    SitemapCategory.Top100,
    SitemapCategory.Social,
    SitemapCategory.Users,
    SitemapCategory.Chats,
  };

  private readonly IConfiguration _config;
  private readonly string _sourceRoot;
  private readonly string _folder;
  private readonly string _indexPath;
  private readonly SemaphoreSlim _lock = new(1, 1);
  private readonly Lazy<Task> _ready;

  public SitemapService(IConfiguration config)
  {
    _config = config;
    _sourceRoot = Path.GetFullPath(Path.Combine(Directory.GetCurrentDirectory(), "../maxhanna.Client/src"));
    _folder = Path.Combine(_sourceRoot, "sitemaps");
    _indexPath = Path.Combine(_sourceRoot, "sitemap.xml");
    _ready = new Lazy<Task>(() => EnsureCreatedAsync());
  }

  public Task EnsureReadyAsync() => _ready.Value;

  public static string FileName(SitemapCategory category) => category switch
  {
    SitemapCategory.Pages => "pages.xml",
    SitemapCategory.Media => "media-1.xml",
    SitemapCategory.Social => "social.xml",
    SitemapCategory.Memes => "memes.xml",
    SitemapCategory.Recipes => "recipes.xml",
    SitemapCategory.News => "news.xml",
    SitemapCategory.NewsArticles => "news-articles.xml",
    SitemapCategory.Books => "books.xml",
    SitemapCategory.Music => "music.xml",
    SitemapCategory.Movies => "movies.xml",
    SitemapCategory.Planter => "plants.xml",
    SitemapCategory.Top100 => "top.xml",
    SitemapCategory.Users => "users.xml",
    SitemapCategory.Chats => "chats.xml",
    _ => "latest.xml",
  };

  public static SitemapCategory CategoryForUrl(string url)
  {
    try
    {
      var segments = new Uri(url).AbsolutePath
        .Trim('/')
        .Split('/', StringSplitOptions.RemoveEmptyEntries);
      var first = segments.FirstOrDefault()?.ToLowerInvariant();
      if (first == "news" && segments.Length > 1 && int.TryParse(segments[1], out _))
      {
        return SitemapCategory.NewsArticles;
      }
      return first switch
      {
        "file" or "media" => SitemapCategory.Media,
        "social" => SitemapCategory.Social,
        "memes" => SitemapCategory.Memes,
        "recipe" => SitemapCategory.Recipes,
        "news" => SitemapCategory.News,
        "books" => SitemapCategory.Books,
        "music" => SitemapCategory.Music,
        "movie" => SitemapCategory.Movies,
        "planter" => SitemapCategory.Planter,
        "top" => SitemapCategory.Top100,
        "user" => SitemapCategory.Users,
        "chat" => SitemapCategory.Chats,
        _ => SitemapCategory.Pages,
      };
    }
    catch
    {
      return SitemapCategory.Pages;
    }
  }

  public async Task UpsertManyAsync(SitemapCategory category, IEnumerable<XElement> urlElements)
  {
    var elements = urlElements
      .Where(element => !string.IsNullOrWhiteSpace((string?)element.Element(Ns + "loc")))
      .Select(element => new XElement(element))
      .ToList();
    if (elements.Count == 0) return;

    await EnsureReadyAsync();
    await _lock.WaitAsync();
    try
    {
      var urls = elements
        .Select(element => (string?)element.Element(Ns + "loc"))
        .Where(url => !string.IsNullOrWhiteSpace(url))
        .ToHashSet(StringComparer.OrdinalIgnoreCase);

      if (category == SitemapCategory.Media)
      {
        foreach (var element in elements)
        {
          await UpsertMediaLockedAsync(element);
        }
      }
      else
      {
        var path = CategoryPath(category);
        var document = LoadOrCreate(path);
        document.Root?.Elements(Ns + "url")
          .Where(element => urls.Contains((string?)element.Element(Ns + "loc")))
          .Remove();
        foreach (var element in elements)
        {
          document.Root?.Add(element);
        }
        Save(document, path);
      }

      var latestPath = CategoryPath(SitemapCategory.Latest);
      var latest = LoadOrCreate(latestPath);
      var latestEntries = latest.Root?.Elements(Ns + "url").ToList() ?? new List<XElement>();
      latestEntries.RemoveAll(entry => urls.Contains((string?)entry.Element(Ns + "loc")));
      latestEntries.InsertRange(0, elements.Select(element => new XElement(element)));
      if (latestEntries.Count > LatestLimit)
      {
        latestEntries.RemoveRange(LatestLimit, latestEntries.Count - LatestLimit);
      }
      latest.Root?.ReplaceNodes(latestEntries);
      Save(latest, latestPath);
      WriteIndex();
    }
    finally
    {
      _lock.Release();
    }
  }

  public async Task UpsertAsync(SitemapCategory category, XElement urlElement)
  {
    var url = (string?)urlElement.Element(Ns + "loc");
    if (string.IsNullOrWhiteSpace(url)) return;

    await EnsureReadyAsync();
    await _lock.WaitAsync();
    try
    {
      if (category == SitemapCategory.Media)
      {
        await UpsertMediaLockedAsync(urlElement);
      }
      else
      {
        var path = CategoryPath(category);
        var document = LoadOrCreate(path);
        var existing = document.Root?.Elements(Ns + "url")
          .FirstOrDefault(element => (string?)element.Element(Ns + "loc") == url);
        existing?.Remove();
        document.Root?.Add(new XElement(urlElement));
        Save(document, path);
      }

      await UpsertLatestLockedAsync(urlElement);
      WriteIndex();
    }
    finally
    {
      _lock.Release();
    }
  }

  public async Task<SitemapCategory?> FindCategoryAsync(string url)
  {
    await EnsureReadyAsync();
    await _lock.WaitAsync();
    try
    {
      foreach (var category in IndexOrder)
      {
        if (category == SitemapCategory.Latest) continue;
        if (category == SitemapCategory.Media)
        {
          if (MediaContainsLocked(url)) return category;
          continue;
        }
        var document = LoadOrCreate(CategoryPath(category));
        if (document.Root?.Elements(Ns + "url")
          .Any(entry => (string?)entry.Element(Ns + "loc") == url) == true)
        {
          return category;
        }
      }
      return null;
    }
    finally
    {
      _lock.Release();
    }
  }

  public async Task<bool> UpdateAsync(SitemapCategory category, string url, Action<XElement> update)
  {
    await EnsureReadyAsync();
    await _lock.WaitAsync();
    try
    {
      var found = category == SitemapCategory.Media
        ? UpdateMediaLocked(url, update)
        : UpdateSingleFileLocked(category, url, update);

      var latestPath = CategoryPath(SitemapCategory.Latest);
      var latest = LoadOrCreate(latestPath);
      var latestElement = latest.Root?.Elements(Ns + "url")
        .FirstOrDefault(item => (string?)item.Element(Ns + "loc") == url);
      if (latestElement != null)
      {
        update(latestElement);
        Save(latest, latestPath);
        found = true;
      }

      if (found) WriteIndex();
      return found;
    }
    finally
    {
      _lock.Release();
    }
  }

  public async Task RemoveAsync(SitemapCategory category, string url)
  {
    await EnsureReadyAsync();
    await _lock.WaitAsync();
    try
    {
      var removed = category == SitemapCategory.Media
        ? RemoveMediaLocked(url)
        : RemoveSingleFileLocked(category, url);

      var latestPath = CategoryPath(SitemapCategory.Latest);
      var latest = LoadOrCreate(latestPath);
      var latestElement = latest.Root?.Elements(Ns + "url")
        .FirstOrDefault(item => (string?)item.Element(Ns + "loc") == url);
      if (latestElement != null)
      {
        latestElement.Remove();
        Save(latest, latestPath);
        removed = true;
      }

      if (removed) WriteIndex();
    }
    finally
    {
      _lock.Release();
    }
  }

  private Task EnsureMediaPagesLockedAsync()
  {
    var legacyPath = Path.Combine(_folder, "media.xml");
    var pages = MediaPageNumbers();
    var needsRewrite = System.IO.File.Exists(legacyPath) || pages.Count == 0 || !pages.Contains(1);
    if (!needsRewrite)
    {
      foreach (var page in pages)
      {
        if (CountUrls(MediaPagePath(page)) > MediaPageLimit)
        {
          needsRewrite = true;
          break;
        }
      }
    }
    if (!needsRewrite) return Task.CompletedTask;

    var entries = new List<XElement>();
    foreach (var page in pages)
    {
      entries.AddRange(LoadOrCreate(MediaPagePath(page)).Root?.Elements(Ns + "url") ?? Enumerable.Empty<XElement>());
    }
    if (System.IO.File.Exists(legacyPath))
    {
      entries.AddRange(LoadOrCreate(legacyPath).Root?.Elements(Ns + "url") ?? Enumerable.Empty<XElement>());
    }
    WriteMediaPagesLocked(entries);
    return Task.CompletedTask;
  }

  private void WriteMediaPagesLocked(IEnumerable<XElement> entries)
  {
    var unique = entries
      .Where(entry => !string.IsNullOrWhiteSpace((string?)entry.Element(Ns + "loc")))
      .GroupBy(entry => (string?)entry.Element(Ns + "loc"), StringComparer.OrdinalIgnoreCase)
      .Select(group => new XElement(group.First()))
      .ToList();
    var pageCount = Math.Max(1, (unique.Count + MediaPageLimit - 1) / MediaPageLimit);
    for (var page = 1; page <= pageCount; page++)
    {
      var document = NewUrlset();
      foreach (var entry in unique.Skip((page - 1) * MediaPageLimit).Take(MediaPageLimit))
      {
        document.Root?.Add(new XElement(entry));
      }
      Save(document, MediaPagePath(page));
    }

    foreach (var page in MediaPageNumbers().Where(page => page > pageCount))
    {
      System.IO.File.Delete(MediaPagePath(page));
    }
    var legacyPath = Path.Combine(_folder, "media.xml");
    if (System.IO.File.Exists(legacyPath)) System.IO.File.Delete(legacyPath);
  }

  private async Task UpsertMediaLockedAsync(XElement urlElement)
  {
    var url = (string?)urlElement.Element(Ns + "loc");
    if (string.IsNullOrWhiteSpace(url)) return;

    var pages = MediaPageNumbers();
    if (pages.Count == 0)
    {
      await EnsureMediaPagesLockedAsync();
      pages = MediaPageNumbers();
    }

    var documents = new Dictionary<int, XDocument>();
    foreach (var page in pages)
    {
      documents[page] = LoadOrCreate(MediaPagePath(page));
    }

    foreach (var (page, document) in documents)
    {
      var existing = document.Root?.Elements(Ns + "url")
        .FirstOrDefault(item => (string?)item.Element(Ns + "loc") == url);
      if (existing is null) continue;
      existing.Remove();
      Save(document, MediaPagePath(page));
      break;
    }

    var targetPage = documents.Keys.DefaultIfEmpty(0).Max();
    if (targetPage == 0)
    {
      targetPage = 1;
      documents[targetPage] = NewUrlset();
    }
    var target = documents[targetPage];
    var targetCount = target.Root?.Elements(Ns + "url").Count() ?? 0;
    if (targetCount >= MediaPageLimit)
    {
      targetPage = documents.Keys.Max() + 1;
      target = NewUrlset();
      documents[targetPage] = target;
    }
    target.Root?.Add(new XElement(urlElement));
    Save(target, MediaPagePath(targetPage));
    DeleteEmptyMediaPagesLocked();
  }

  private bool UpdateMediaLocked(string url, Action<XElement> update)
  {
    foreach (var page in MediaPageNumbers())
    {
      var document = LoadOrCreate(MediaPagePath(page));
      var element = document.Root?.Elements(Ns + "url")
        .FirstOrDefault(item => (string?)item.Element(Ns + "loc") == url);
      if (element is null) continue;
      update(element);
      Save(document, MediaPagePath(page));
      return true;
    }
    return false;
  }

  private bool RemoveMediaLocked(string url)
  {
    foreach (var page in MediaPageNumbers())
    {
      var document = LoadOrCreate(MediaPagePath(page));
      var element = document.Root?.Elements(Ns + "url")
        .FirstOrDefault(item => (string?)item.Element(Ns + "loc") == url);
      if (element is null) continue;
      element.Remove();
      Save(document, MediaPagePath(page));
      DeleteEmptyMediaPagesLocked();
      return true;
    }
    return false;
  }

  private bool MediaContainsLocked(string url)
    => MediaPageNumbers().Any(page => LoadOrCreate(MediaPagePath(page)).Root?.Elements(Ns + "url")
      .Any(item => (string?)item.Element(Ns + "loc") == url) == true);

  private bool UpdateSingleFileLocked(SitemapCategory category, string url, Action<XElement> update)
  {
    var path = CategoryPath(category);
    var document = LoadOrCreate(path);
    var element = document.Root?.Elements(Ns + "url")
      .FirstOrDefault(item => (string?)item.Element(Ns + "loc") == url);
    if (element is null) return false;
    update(element);
    Save(document, path);
    return true;
  }

  private bool RemoveSingleFileLocked(SitemapCategory category, string url)
  {
    var path = CategoryPath(category);
    var document = LoadOrCreate(path);
    var element = document.Root?.Elements(Ns + "url")
      .FirstOrDefault(item => (string?)item.Element(Ns + "loc") == url);
    if (element is null) return false;
    element.Remove();
    Save(document, path);
    return true;
  }

  private void DeleteEmptyMediaPagesLocked()
  {
    foreach (var page in MediaPageNumbers().Where(page => page > 1))
    {
      if (CountUrls(MediaPagePath(page)) == 0) System.IO.File.Delete(MediaPagePath(page));
    }
  }

  private int CountUrls(string path)
    => LoadOrCreate(path).Root?.Elements(Ns + "url").Count() ?? 0;

  private List<int> MediaPageNumbers()
  {
    if (!Directory.Exists(_folder)) return new List<int>();
    return Directory.GetFiles(_folder, "media-*.xml")
      .Select(path =>
      {
        var name = Path.GetFileNameWithoutExtension(path);
        return name.StartsWith("media-", StringComparison.OrdinalIgnoreCase)
          && int.TryParse(name["media-".Length..], out var page)
          ? page
          : 0;
      })
      .Where(page => page > 0)
      .Distinct()
      .OrderBy(page => page)
      .ToList();
  }

  private string MediaPagePath(int page) => Path.Combine(_folder, MediaPageFileName(page));

  private static string MediaPageFileName(int page) => $"media-{page}.xml";

  private async Task EnsureCreatedAsync()
  {
    await _lock.WaitAsync();
    try
    {
      Directory.CreateDirectory(_folder);
      await EnsureMediaPagesLockedAsync();
      foreach (var category in IndexOrder)
      {
        if (category != SitemapCategory.Media) EnsureFile(category);
      }

      if (System.IO.File.Exists(_indexPath))
      {
        var current = XDocument.Load(_indexPath);
        if (current.Root?.Name == Ns + "sitemapindex")
        {
          await ReclassifySocialLockedAsync();
          EnsureLandingPages();
          WriteIndex();
          return;
        }
      }

      var oldEntries = new List<XElement>();
      if (System.IO.File.Exists(_indexPath))
      {
        var old = XDocument.Load(_indexPath);
        if (old.Root?.Name == Ns + "urlset")
        {
          oldEntries = old.Root.Elements(Ns + "url").ToList();
        }
      }

      var socialCategories = await LoadSocialCategoriesAsync(oldEntries);
      var grouped = new Dictionary<SitemapCategory, List<XElement>>();
      foreach (var entry in oldEntries)
      {
        var url = (string?)entry.Element(Ns + "loc");
        if (string.IsNullOrWhiteSpace(url)) continue;
        var category = CategoryForUrl(url);
        if (category == SitemapCategory.Social
          && TryStoryId(url, out var storyId)
          && socialCategories.TryGetValue(storyId, out var topicCategory))
        {
          category = topicCategory;
        }
        if (!grouped.TryGetValue(category, out var list))
        {
          list = new List<XElement>();
          grouped[category] = list;
        }
        list.Add(entry);
      }

      foreach (var category in IndexOrder)
      {
        if (category == SitemapCategory.Latest || category == SitemapCategory.Media) continue;
        var document = NewUrlset();
        if (grouped.TryGetValue(category, out var entries))
        {
          foreach (var entry in entries)
          {
            document.Root?.Add(new XElement(entry));
          }
        }
        Save(document, CategoryPath(category));
      }
      var mediaEntries = MediaPageNumbers()
        .SelectMany(page => LoadOrCreate(MediaPagePath(page)).Root?.Elements(Ns + "url") ?? Enumerable.Empty<XElement>())
        .ToList();
      if (grouped.TryGetValue(SitemapCategory.Media, out var groupedMediaEntries))
      {
        mediaEntries.AddRange(groupedMediaEntries);
      }
      WriteMediaPagesLocked(mediaEntries);

      var latest = NewUrlset();
      var latestEntries = oldEntries
        .Where(entry => !string.IsNullOrWhiteSpace((string?)entry.Element(Ns + "loc")))
        .OrderByDescending(entry => ReadLastModified(entry))
        .Take(LatestLimit);
      foreach (var entry in latestEntries)
      {
        latest.Root?.Add(new XElement(entry));
      }
      Save(latest, CategoryPath(SitemapCategory.Latest));

      EnsureLandingPages();
      WriteIndex();
    }
    finally
    {
      _lock.Release();
    }
  }

  private async Task ReclassifySocialLockedAsync()
  {
    var socialPath = CategoryPath(SitemapCategory.Social);
    var social = LoadOrCreate(socialPath);
    var socialEntries = social.Root?.Elements(Ns + "url").ToList() ?? new List<XElement>();
    if (socialEntries.Count == 0) return;

    var categories = await LoadSocialCategoriesAsync(socialEntries);
    if (categories.Count == 0) return;

    var moved = false;
    foreach (var entry in socialEntries)
    {
      var url = (string?)entry.Element(Ns + "loc");
      if (string.IsNullOrWhiteSpace(url)
        || !TryStoryId(url, out var storyId)
        || !categories.TryGetValue(storyId, out var target)
        || target == SitemapCategory.Social)
      {
        continue;
      }

      var targetPath = CategoryPath(target);
      var targetDocument = LoadOrCreate(targetPath);
      if (targetDocument.Root?.Elements(Ns + "url")
        .Any(item => (string?)item.Element(Ns + "loc") == url) != true)
      {
        targetDocument.Root?.Add(new XElement(entry));
        Save(targetDocument, targetPath);
      }
      entry.Remove();
      moved = true;
    }

    if (moved) Save(social, socialPath);
  }

  private async Task<Dictionary<int, SitemapCategory>> LoadSocialCategoriesAsync(List<XElement> entries)
  {
    var result = new Dictionary<int, SitemapCategory>();
    var ids = entries
      .Select(entry => (string?)entry.Element(Ns + "loc"))
      .Where(url => CategoryForUrl(url ?? string.Empty) == SitemapCategory.Social)
      .Select(url => TryStoryId(url ?? string.Empty, out var id) ? id : 0)
      .Where(id => id > 0)
      .Distinct()
      .ToList();
    if (ids.Count == 0) return result;

    try
    {
      var connectionString = _config.GetValue<string>("ConnectionStrings:maxhanna");
      if (string.IsNullOrWhiteSpace(connectionString)) return result;

      await using var conn = new MySqlConnection(connectionString);
      await conn.OpenAsync();
      var sql = $@"
        SELECT s.id,
          MAX(CASE WHEN LOWER(t.topic) = 'news' THEN 1 ELSE 0 END) AS is_news,
          MAX(CASE WHEN LOWER(t.topic) = 'meme' THEN 1 ELSE 0 END) AS is_meme
        FROM maxhanna.stories s
        JOIN maxhanna.story_topics st ON st.story_id = s.id
        JOIN maxhanna.topics t ON t.id = st.topic_id
        WHERE s.id IN ({string.Join(",", ids)})
        GROUP BY s.id;";
      await using var cmd = new MySqlCommand(sql, conn);
      await using var reader = await cmd.ExecuteReaderAsync();
      while (await reader.ReadAsync())
      {
        var id = reader.GetInt32("id");
        if (reader.GetInt32("is_news") == 1)
        {
          result[id] = SitemapCategory.News;
        }
        else if (reader.GetInt32("is_meme") == 1)
        {
          result[id] = SitemapCategory.Memes;
        }
      }
    }
    catch
    {
      // The split still works without the database; only the topic-aware
      // sorting of old social posts is skipped.
    }
    return result;
  }

  private async Task UpsertLatestLockedAsync(XElement urlElement)
  {
    var url = (string?)urlElement.Element(Ns + "loc");
    if (string.IsNullOrWhiteSpace(url)) return;

    var path = CategoryPath(SitemapCategory.Latest);
    var latest = LoadOrCreate(path);
    var entries = latest.Root?.Elements(Ns + "url").ToList() ?? new List<XElement>();
    entries.RemoveAll(entry => (string?)entry.Element(Ns + "loc") == url);
    entries.Insert(0, new XElement(urlElement));
    if (entries.Count > LatestLimit)
    {
      entries.RemoveRange(LatestLimit, entries.Count - LatestLimit);
    }
    latest.Root?.ReplaceNodes(entries);
    Save(latest, path);
    await Task.CompletedTask;
  }

  private void EnsureLandingPages()
  {
    AddLandingPage(SitemapCategory.Media, $"{BaseUrl}/File");
    AddLandingPage(SitemapCategory.Social, $"{BaseUrl}/Social");
    AddLandingPage(SitemapCategory.Memes, $"{BaseUrl}/Memes");
    AddLandingPage(SitemapCategory.Recipes, $"{BaseUrl}/Recipe");
    AddLandingPage(SitemapCategory.News, $"{BaseUrl}/News");
    AddLandingPage(SitemapCategory.Books, $"{BaseUrl}/Books");
    AddLandingPage(SitemapCategory.Music, $"{BaseUrl}/Music");
    AddLandingPage(SitemapCategory.Movies, $"{BaseUrl}/Movie");
    AddLandingPage(SitemapCategory.Planter, $"{BaseUrl}/Planter");
    AddLandingPage(SitemapCategory.Top100, $"{BaseUrl}/Top");
  }

  private void AddLandingPage(SitemapCategory category, string url)
  {
    var element = new XElement(Ns + "url",
      new XElement(Ns + "loc", url),
      new XElement(Ns + "lastmod", DateTime.UtcNow.ToString("yyyy-MM-dd")),
      new XElement(Ns + "changefreq", "daily"),
      new XElement(Ns + "priority", "0.6"));
    if (category == SitemapCategory.Media)
    {
      if (MediaContainsLocked(url)) return;
      UpsertMediaLockedAsync(element).GetAwaiter().GetResult();
      return;
    }

    var path = CategoryPath(category);
    var document = LoadOrCreate(path);
    if (document.Root?.Elements(Ns + "url").Any(entry => (string?)entry.Element(Ns + "loc") == url) == true)
    {
      return;
    }
    document.Root?.Add(element);
    Save(document, path);
  }

  private void WriteIndex()
  {
    var sitemaps = new List<XElement>();
    foreach (var category in IndexOrder)
    {
      if (category == SitemapCategory.Media)
      {
        foreach (var page in MediaPageNumbers())
        {
          var pagePath = MediaPagePath(page);
          sitemaps.Add(new XElement(Ns + "sitemap",
            new XElement(Ns + "loc", $"{BaseUrl}/sitemaps/{MediaPageFileName(page)}"),
            new XElement(Ns + "lastmod", LastModified(pagePath))));
        }
        continue;
      }

      var path = CategoryPath(category);
      sitemaps.Add(new XElement(Ns + "sitemap",
        new XElement(Ns + "loc", $"{BaseUrl}/sitemaps/{FileName(category)}"),
        new XElement(Ns + "lastmod", LastModified(path))));
    }

    var document = new XDocument(new XElement(Ns + "sitemapindex", sitemaps));
    Save(document, _indexPath);
  }

  private void EnsureFile(SitemapCategory category)
  {
    var path = CategoryPath(category);
    if (System.IO.File.Exists(path)) return;
    Save(NewUrlset(), path);
  }

  private XDocument LoadOrCreate(string path)
  {
    if (!System.IO.File.Exists(path))
    {
      return NewUrlset();
    }
    var document = XDocument.Load(path);
    EnsureNamespaces(document);
    return document;
  }

  private static XDocument NewUrlset()
  {
    var document = new XDocument(new XElement(Ns + "urlset"));
    EnsureNamespaces(document);
    return document;
  }

  private static void EnsureNamespaces(XDocument document)
  {
    var root = document.Root;
    if (root == null) return;
    root.SetAttributeValue(XNamespace.Xmlns + "video", VideoNs.NamespaceName);
    root.SetAttributeValue(XNamespace.Xmlns + "image", ImageNs.NamespaceName);
    root.SetAttributeValue(XNamespace.Xmlns + "social", SocialNs.NamespaceName);
  }

  private static void Save(XDocument document, string path)
  {
    var folder = Path.GetDirectoryName(path);
    if (!string.IsNullOrEmpty(folder)) Directory.CreateDirectory(folder);
    var temp = path + ".tmp";
    document.Save(temp);
    System.IO.File.Move(temp, path, true);
  }

  private string CategoryPath(SitemapCategory category)
    => Path.Combine(_folder, FileName(category));

  private static DateTime ReadLastModified(XElement entry)
  {
    var value = (string?)entry.Element(Ns + "lastmod");
    return DateTime.TryParse(value, out var date) ? date : DateTime.MinValue;
  }

  private static string LastModified(string path)
    => System.IO.File.Exists(path)
      ? System.IO.File.GetLastWriteTimeUtc(path).ToString("yyyy-MM-dd")
      : DateTime.UtcNow.ToString("yyyy-MM-dd");

  private static bool TryStoryId(string url, out int storyId)
  {
    storyId = 0;
    if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return false;
    var segments = uri.AbsolutePath.Trim('/').Split('/', StringSplitOptions.RemoveEmptyEntries);
    return segments.Length >= 2
      && string.Equals(segments[0], "Social", StringComparison.OrdinalIgnoreCase)
      && int.TryParse(segments[1], out storyId);
  }
}
