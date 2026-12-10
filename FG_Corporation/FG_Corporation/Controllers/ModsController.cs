using System.Security.Claims;
using System.Text.RegularExpressions;
using FG_Corporation.Data;
using FG_Corporation.DTOs;
using FG_Corporation.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace FG_Corporation.Controllers
{
    // Seccion "Mods". No tiene tablas propias: un mod es un Post con Type = Mod,
    //   - PostFile  -> archivo del mod (Order 0) y portada opcional (Order 1, tipo imagen)
    //   - PostVersion -> version publicada + notas de instalacion (Changelog)
    //   - Likes / Comments / Ratings / Downloads / Tags -> la infraestructura de Posts de siempre
    // Los mods NO aparecen en GET api/posts/feed. Comentarios, likes, calificaciones y
    // eliminacion siguen usando api/posts/{id}/... y DELETE api/posts/{id}.
    [ApiController]
    [Route("api/[controller]")]
    public class ModsController : ApiControllerBase
    {
        private readonly AppDbContext _context;
        private readonly IWebHostEnvironment _env;
        private readonly IConfiguration _config;

        public ModsController(AppDbContext context, IWebHostEnvironment env, IConfiguration config)
        {
            _context = context;
            _env = env;
            _config = config;
        }

        // ---------- Archivos permitidos ----------
        private const string ModUrlPrefix = "/uploads/mods/";
        private const string CoverUrlPrefix = "/uploads/posts/";   // misma carpeta que las fotos del feed
        private static readonly string[] ModExtensions = { ".zip", ".rar", ".7z" };
        private static readonly string[] CoverExtensions = { ".jpg", ".jpeg", ".png", ".webp" };
        private static readonly string[] CoverTypes = { "jpg", "jpeg", "png", "webp" };

        private const int MaxTags = 8;
        private static readonly Regex TagRegex = new(@"^[\p{L}\p{N}_-]{1,30}$", RegexOptions.Compiled);

        private long MaxModSizeBytes =>
            (_config.GetValue<long?>("Uploads:MaxModSizeMB") ?? 200) * 1024 * 1024;

        private string WebRoot => _env.WebRootPath ?? Path.Combine(_env.ContentRootPath, "wwwroot");
        private string ModsFolder => Path.Combine(WebRoot, "uploads", "mods");
        private string CoversFolder => Path.Combine(WebRoot, "uploads", "posts");

        // Id del usuario si la peticion trae token valido (los GET son publicos); 0 si no.
        private int OptionalUserId =>
            int.TryParse(User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out var id) ? id : 0;

        private static bool IsCoverType(string? fileType) =>
            fileType != null && CoverTypes.Contains(fileType.ToLowerInvariant());

        // Verifica los primeros bytes (no basta con confiar en la extension)
        private static async Task<bool> HasValidArchiveSignatureAsync(IFormFile file, string ext)
        {
            var h = new byte[8];
            await using var stream = file.OpenReadStream();
            var read = await stream.ReadAtLeastAsync(h, h.Length, throwOnEndOfStream: false);
            if (read < 6) return false;

            return ext switch
            {
                // ZIP: "PK" + 03 04 (normal) o 05 06 (vacio)
                ".zip" => h[0] == 0x50 && h[1] == 0x4B && ((h[2] == 0x03 && h[3] == 0x04) || (h[2] == 0x05 && h[3] == 0x06)),
                // RAR 4/5: "Rar!" 1A 07
                ".rar" => h[0] == 0x52 && h[1] == 0x61 && h[2] == 0x72 && h[3] == 0x21 && h[4] == 0x1A && h[5] == 0x07,
                // 7z: '7' 'z' BC AF 27 1C
                ".7z" => h[0] == 0x37 && h[1] == 0x7A && h[2] == 0xBC && h[3] == 0xAF && h[4] == 0x27 && h[5] == 0x1C,
                _ => false
            };
        }

        // Nombre de archivo plano dentro de una carpeta de uploads (evita path traversal)
        private static bool TryGetSafeName(string url, string prefix, out string name)
        {
            name = url.Substring(prefix.Length);
            return name.Length > 0 && Path.GetFileName(name) == name && !name.Contains("..");
        }

        // Archivo del mod: subido por api/mods/upload o enlace https externo
        private bool TryResolveModFile(string? url, out string normalizedUrl, out string fileType, out long size)
        {
            normalizedUrl = string.Empty;
            fileType = string.Empty;
            size = 0;

            if (string.IsNullOrWhiteSpace(url) || url.Length > 2048) return false;
            url = url.Trim();

            if (url.StartsWith(ModUrlPrefix, StringComparison.Ordinal))
            {
                if (!TryGetSafeName(url, ModUrlPrefix, out var name)) return false;
                var ext = Path.GetExtension(name).ToLowerInvariant();
                if (!ModExtensions.Contains(ext)) return false;

                var info = new FileInfo(Path.Combine(ModsFolder, name));
                if (!info.Exists) return false;

                normalizedUrl = url;
                fileType = ext.TrimStart('.');
                size = info.Length;
                return true;
            }

            // Enlace externo (Drive, Mega, GitHub, CurseForge...): https, sin credenciales, sin localhost
            if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return false;
            if (uri.Scheme != Uri.UriSchemeHttps || !string.IsNullOrEmpty(uri.UserInfo)) return false;
            if (uri.IsLoopback || !uri.Host.Contains('.')) return false;

            normalizedUrl = uri.AbsoluteUri;
            fileType = "link";
            size = 0;
            return true;
        }

        // Portada: solo imagenes ya subidas a /uploads/posts/ con api/posts/upload
        private bool TryResolveCover(string? url, out string fileType, out long size)
        {
            fileType = string.Empty;
            size = 0;

            if (string.IsNullOrWhiteSpace(url) || !url.StartsWith(CoverUrlPrefix, StringComparison.Ordinal)) return false;
            if (!TryGetSafeName(url, CoverUrlPrefix, out var name)) return false;

            var ext = Path.GetExtension(name).ToLowerInvariant();
            if (!CoverExtensions.Contains(ext)) return false;

            var info = new FileInfo(Path.Combine(CoversFolder, name));
            if (!info.Exists) return false;

            fileType = ext.TrimStart('.');
            size = info.Length;
            return true;
        }

        private static List<string> NormalizeTags(IEnumerable<string>? raw) =>
            (raw ?? Enumerable.Empty<string>())
                .Select(t => (t ?? string.Empty).Trim().TrimStart('#').ToLowerInvariant())
                .Where(t => TagRegex.IsMatch(t))
                .Distinct()
                .Take(MaxTags)
                .ToList();

        // ---------- GET api/mods?search=&gameId=&tag=&userId=&sort=recent|downloads|rating|likes&page=1&pageSize=12 ----------
        [HttpGet]
        public async Task<ActionResult<ModPageDto>> GetMods(
            [FromQuery] string? search,
            [FromQuery] int? gameId,
            [FromQuery] string? tag,
            [FromQuery] int? userId,
            [FromQuery] string? sort,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 12)
        {
            page = Math.Max(1, page);
            pageSize = Math.Clamp(pageSize, 1, 50);

            var query = _context.Posts.Where(p => p.Type == PostType.Mod);

            if (gameId.HasValue)
                query = query.Where(p => p.GameId == gameId.Value);

            if (userId.HasValue)
                query = query.Where(p => p.UserId == userId.Value);

            if (!string.IsNullOrWhiteSpace(tag))
            {
                var t = tag.Trim().TrimStart('#').ToLowerInvariant();
                query = query.Where(p => p.Tags.Any(pt => pt.Tag.Name == t));
            }

            if (!string.IsNullOrWhiteSpace(search))
            {
                var s = search.Trim();
                if (s.Length > 100) s = s.Substring(0, 100);
                query = query.Where(p =>
                    p.Title.Contains(s)
                    || (p.Description != null && p.Description.Contains(s))
                    || (p.Game != null && p.Game.Name.Contains(s))
                    || p.User.Username.Contains(s)
                    || p.Tags.Any(pt => pt.Tag.Name.Contains(s)));
            }

            var total = await query.CountAsync();

            IOrderedQueryable<Post> ordered = (sort ?? "recent").ToLowerInvariant() switch
            {
                "downloads" => query.OrderByDescending(p => p.Downloads.Count).ThenByDescending(p => p.CreatedAt),
                "rating" => query.OrderByDescending(p => p.Ratings.Any() ? p.Ratings.Average(r => r.Stars) : 0)
                                 .ThenByDescending(p => p.Ratings.Count)
                                 .ThenByDescending(p => p.CreatedAt),
                "likes" => query.OrderByDescending(p => p.Likes.Count).ThenByDescending(p => p.CreatedAt),
                _ => query.OrderByDescending(p => p.CreatedAt)
            };

            var items = await ProjectAsync(ordered.Skip((page - 1) * pageSize).Take(pageSize));

            return Ok(new ModPageDto { Total = total, Page = page, PageSize = pageSize, Items = items });
        }

        // ---------- GET api/mods/5 ----------
        [HttpGet("{id:int}")]
        public async Task<ActionResult<ModDto>> GetById(int id)
        {
            var mod = await GetModDtoById(id);
            if (mod == null) return NotFound("Mod no encontrado.");
            return Ok(mod);
        }

        // ---------- GET api/mods/tags?gameId=1  (etiquetas mas usadas en mods) ----------
        [HttpGet("tags")]
        public async Task<ActionResult<IEnumerable<ModTagDto>>> GetTags([FromQuery] int? gameId)
        {
            var query = _context.PostTags.Where(pt => pt.Post.Type == PostType.Mod);
            if (gameId.HasValue)
                query = query.Where(pt => pt.Post.GameId == gameId.Value);

            var tags = await query
                .GroupBy(pt => pt.Tag.Name)
                .OrderByDescending(g => g.Count())
                .ThenBy(g => g.Key)
                .Take(20)
                .Select(g => new ModTagDto { Name = g.Key, Count = g.Count() })
                .ToListAsync();

            return Ok(tags);
        }

        // ---------- POST api/mods/upload  (requiere login) -> form-data con el campo "file" (.zip / .rar / .7z) ----------
        // El limite de tamano se aplica en Program.cs (middleware) leyendo Uploads:MaxModSizeMB
        [Authorize]
        [HttpPost("upload")]
        public async Task<IActionResult> UploadModFile(IFormFile file)
        {
            if (file == null || file.Length == 0)
                return BadRequest("No se envio ningun archivo.");

            if (file.Length > MaxModSizeBytes)
                return BadRequest($"El archivo supera el limite de {MaxModSizeBytes / (1024 * 1024)} MB.");

            var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
            if (!ModExtensions.Contains(ext))
                return BadRequest("Extension no permitida. Usa .zip, .rar o .7z.");

            if (!await HasValidArchiveSignatureAsync(file, ext))
                return BadRequest("El contenido del archivo no corresponde a un .zip, .rar o .7z valido.");

            Directory.CreateDirectory(ModsFolder);

            var fileName = $"{Guid.NewGuid():N}{ext}";
            var fullPath = Path.Combine(ModsFolder, fileName);

            await using (var stream = new FileStream(fullPath, FileMode.Create))
            {
                await file.CopyToAsync(stream);
            }

            return Ok(new { url = $"{ModUrlPrefix}{fileName}", fileType = ext.TrimStart('.'), size = file.Length });
        }

        // ---------- POST api/mods  (requiere login; el autor sale del token) ----------
        [Authorize]
        [HttpPost]
        public async Task<ActionResult<ModDto>> Create(CreateModDto dto)
        {
            var title = (dto.Title ?? string.Empty).Trim();
            if (title.Length == 0) return BadRequest("El titulo es obligatorio.");
            if (title.Length > 150) return BadRequest("El titulo no puede pasar de 150 caracteres.");

            var version = (dto.Version ?? string.Empty).Trim();
            if (version.Length == 0) return BadRequest("La version del mod es obligatoria.");
            if (version.Length > 20) return BadRequest("La version no puede pasar de 20 caracteres.");

            if (!dto.GameId.HasValue || !await _context.Games.AnyAsync(g => g.Id == dto.GameId.Value))
                return BadRequest("Elige un juego compatible valido.");

            var description = string.IsNullOrWhiteSpace(dto.Description) ? null : dto.Description.Trim();
            if (description != null && description.Length > 5000)
                return BadRequest("La descripcion no puede pasar de 5000 caracteres.");

            var notes = string.IsNullOrWhiteSpace(dto.InstallNotes) ? null : dto.InstallNotes.Trim();
            if (notes != null && notes.Length > 3000)
                return BadRequest("Las notas de instalacion no pueden pasar de 3000 caracteres.");

            if (!TryResolveModFile(dto.FileUrl, out var fileUrl, out var fileType, out var fileSize))
                return BadRequest("Archivo del mod invalido. Sube un .zip, .rar o .7z, o pega un enlace https.");

            var files = new List<PostFile>
            {
                new PostFile { FileUrl = fileUrl, FileType = fileType, FileSize = fileSize, Order = 0 }
            };

            if (!string.IsNullOrWhiteSpace(dto.CoverUrl))
            {
                if (!TryResolveCover(dto.CoverUrl.Trim(), out var coverType, out var coverSize))
                    return BadRequest("Portada invalida. Sube una imagen .jpg, .png o .webp.");

                files.Add(new PostFile { FileUrl = dto.CoverUrl.Trim(), FileType = coverType, FileSize = coverSize, Order = 1 });
            }

            var post = new Post
            {
                UserId = CurrentUserId,
                Type = PostType.Mod,
                Title = title,
                Description = description,
                GameId = dto.GameId,
                Files = files,
                Versions = new List<PostVersion>
                {
                    new PostVersion
                    {
                        VersionNumber = version,
                        Changelog = notes,
                        FileUrl = fileUrl,
                        ReleasedAt = DateTime.UtcNow
                    }
                },
                CreatedAt = DateTime.UtcNow
            };

            // Etiquetas: reutiliza las existentes y crea las nuevas, todo en el mismo SaveChanges
            var tagNames = NormalizeTags(dto.Tags);
            if (tagNames.Count > 0)
            {
                var existing = await _context.Tags.Where(t => tagNames.Contains(t.Name)).ToListAsync();
                foreach (var name in tagNames)
                {
                    var tag = existing.FirstOrDefault(t => string.Equals(t.Name, name, StringComparison.OrdinalIgnoreCase));
                    if (tag == null)
                    {
                        tag = new Tag { Name = name };
                        existing.Add(tag);
                    }
                    post.Tags.Add(new PostTag { Tag = tag });
                }
            }

            _context.Posts.Add(post);
            await _context.SaveChangesAsync();

            var result = await GetModDtoById(post.Id);
            return CreatedAtAction(nameof(GetById), new { id = post.Id }, result);
        }

        // ---------- POST api/mods/5/download  (requiere login) ----------
        // Registra la descarga y devuelve el archivo del mod (no la portada).
        [Authorize]
        [HttpPost("{id:int}/download")]
        public async Task<IActionResult> DownloadMod(int id)
        {
            var post = await _context.Posts
                .Include(p => p.Files)
                .FirstOrDefaultAsync(p => p.Id == id && p.Type == PostType.Mod);
            if (post == null) return NotFound("Mod no encontrado.");

            var file = post.Files.OrderBy(f => f.Order).FirstOrDefault(f => !IsCoverType(f.FileType));
            if (file == null) return NotFound("Este mod no tiene archivo para descargar.");

            _context.Downloads.Add(new Download { PostId = id, UserId = CurrentUserId, DownloadedAt = DateTime.UtcNow });
            await _context.SaveChangesAsync();

            return Ok(new { url = file.FileUrl, fileType = file.FileType });
        }

        // ---------- Helpers ----------
        private async Task<ModDto?> GetModDtoById(int id)
        {
            var list = await ProjectAsync(_context.Posts.Where(p => p.Id == id && p.Type == PostType.Mod));
            return list.FirstOrDefault();
        }

        // Proyecta posts (ya filtrados / ordenados / paginados) a ModDto conservando el orden
        private async Task<List<ModDto>> ProjectAsync(IQueryable<Post> query)
        {
            var uid = OptionalUserId;

            var rows = await query.Select(p => new
            {
                p.Id,
                p.Title,
                p.Description,
                p.CreatedAt,
                AuthorId = p.User.Id,
                AuthorName = p.User.Username,
                AuthorAvatar = p.User.AvatarUrl,
                p.GameId,
                GameName = p.Game != null ? p.Game.Name : null,
                Version = p.Versions.OrderByDescending(v => v.ReleasedAt).ThenByDescending(v => v.Id)
                                    .Select(v => v.VersionNumber).FirstOrDefault(),
                Notes = p.Versions.OrderByDescending(v => v.ReleasedAt).ThenByDescending(v => v.Id)
                                  .Select(v => v.Changelog).FirstOrDefault(),
                Files = p.Files.OrderBy(f => f.Order)
                               .Select(f => new { f.FileUrl, f.FileType, f.FileSize }).ToList(),
                Likes = p.Likes.Count,
                Comments = p.Comments.Count,
                Downloads = p.Downloads.Count,
                Ratings = p.Ratings.Count,
                Average = p.Ratings.Any() ? p.Ratings.Average(r => r.Stars) : 0,
                LikedByMe = uid != 0 && p.Likes.Any(l => l.UserId == uid),
                Tags = p.Tags.Select(t => t.Tag.Name).ToList()
            }).ToListAsync();

            return rows.Select(r =>
            {
                var modFile = r.Files.FirstOrDefault(f => !IsCoverType(f.FileType));
                var cover = r.Files.FirstOrDefault(f => IsCoverType(f.FileType));
                return new ModDto
                {
                    Id = r.Id,
                    Title = r.Title,
                    Description = r.Description,
                    CreatedAt = r.CreatedAt,
                    User = new UserSummaryDto { Id = r.AuthorId, Username = r.AuthorName, AvatarUrl = r.AuthorAvatar },
                    GameId = r.GameId,
                    GameName = r.GameName,
                    Version = r.Version,
                    InstallNotes = r.Notes,
                    CoverUrl = cover?.FileUrl,
                    FileUrl = modFile?.FileUrl,
                    FileType = modFile?.FileType,
                    FileSize = modFile?.FileSize ?? 0,
                    LikesCount = r.Likes,
                    CommentsCount = r.Comments,
                    DownloadsCount = r.Downloads,
                    RatingsCount = r.Ratings,
                    AverageRating = r.Average,
                    LikedByMe = r.LikedByMe,
                    Tags = r.Tags
                };
            }).ToList();
        }
    }
}
