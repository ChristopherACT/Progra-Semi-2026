using FG_Corporation.Data;
using FG_Corporation.DTOs;
using FG_Corporation.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace FG_Corporation.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class PostsController : ApiControllerBase
    {
        private readonly AppDbContext _context;
        private readonly IWebHostEnvironment _env;

        private static readonly string[] AllowedExtensions =
            { ".zip", ".rar", ".png", ".jpg", ".jpeg", ".gif", ".mp4", ".mov", ".pdf", ".docx", ".txt" };

        private const long MaxFileSizeBytes = 500_000_000; // 500 MB

        private static readonly string[] ImageExtensions = { ".jpg", ".jpeg", ".png", ".webp" };
        private const long MaxImageSizeBytes = 10 * 1024 * 1024; // 10 MB
        private const string PostImagesUrlPrefix = "/uploads/posts/";

        private string PostImagesFolder =>
            Path.Combine(_env.WebRootPath ?? Path.Combine(_env.ContentRootPath, "wwwroot"), "uploads", "posts");

        // Verifica los primeros bytes del archivo (no basta con confiar en la extension)
        private static async Task<bool> HasValidImageSignatureAsync(IFormFile file, string ext)
        {
            var header = new byte[12];
            await using var stream = file.OpenReadStream();
            var read = await stream.ReadAtLeastAsync(header, header.Length, throwOnEndOfStream: false);
            if (read < 12) return false;

            return ext switch
            {
                ".jpg" or ".jpeg" => header[0] == 0xFF && header[1] == 0xD8 && header[2] == 0xFF,
                ".png" => header[0] == 0x89 && header[1] == 0x50 && header[2] == 0x4E && header[3] == 0x47
                          && header[4] == 0x0D && header[5] == 0x0A && header[6] == 0x1A && header[7] == 0x0A,
                ".webp" => header[0] == 0x52 && header[1] == 0x49 && header[2] == 0x46 && header[3] == 0x46   // "RIFF"
                           && header[8] == 0x57 && header[9] == 0x45 && header[10] == 0x42 && header[11] == 0x50, // "WEBP"
                _ => false
            };
        }

        // Comprueba que la URL apunte a una imagen realmente subida a uploads/posts (evita rutas arbitrarias / path traversal)
        private bool TryResolveUploadedImage(string? url, out string fileType, out long size)
        {
            fileType = string.Empty;
            size = 0;

            if (string.IsNullOrWhiteSpace(url) || !url.StartsWith(PostImagesUrlPrefix, StringComparison.Ordinal))
                return false;

            var name = url.Substring(PostImagesUrlPrefix.Length);
            if (name.Length == 0 || Path.GetFileName(name) != name || name.Contains(".."))
                return false;

            var ext = Path.GetExtension(name).ToLowerInvariant();
            if (!ImageExtensions.Contains(ext)) return false;

            var info = new FileInfo(Path.Combine(PostImagesFolder, name));
            if (!info.Exists) return false;

            fileType = ext.TrimStart('.');
            size = info.Length;
            return true;
        }

        // ---------- Videos ----------
        private const string VideoUrlPrefix = "/uploads/videos/";
        private static readonly string[] VideoExtensions = { ".mp4", ".webm" };

        // dominio permitido -> valor que se guarda en PostFile.FileType (max 20 chars)
        private static readonly Dictionary<string, string> ExternalVideoHosts = new(StringComparer.OrdinalIgnoreCase)
        {
            ["youtube.com"] = "youtube",
            ["youtu.be"] = "youtube",
            ["twitch.tv"] = "twitch",   // incluye clips.twitch.tv
            ["medal.tv"] = "medal"
        };

        private long MaxVideoSizeBytes =>
            (_config.GetValue<long?>("Uploads:MaxVideoSizeMB") ?? 100) * 1024 * 1024;

        private string VideosFolder =>
            Path.Combine(_env.WebRootPath ?? Path.Combine(_env.ContentRootPath, "wwwroot"), "uploads", "videos");

        // MP4: bytes 4-7 = "ftyp". WebM: cabecera EBML 1A 45 DF A3.
        private static async Task<bool> HasValidVideoSignatureAsync(IFormFile file, string ext)
        {
            var header = new byte[12];
            await using var stream = file.OpenReadStream();
            var read = await stream.ReadAtLeastAsync(header, header.Length, throwOnEndOfStream: false);
            if (read < 12) return false;

            return ext switch
            {
                ".mp4" => header[4] == 0x66 && header[5] == 0x74 && header[6] == 0x79 && header[7] == 0x70,
                ".webm" => header[0] == 0x1A && header[1] == 0x45 && header[2] == 0xDF && header[3] == 0xA3,
                _ => false
            };
        }

        // Acepta un video subido a /uploads/videos/ o un enlace https de un dominio permitido.
        private bool TryResolveVideo(string? url, out string normalizedUrl, out string fileType, out long size)
        {
            normalizedUrl = string.Empty;
            fileType = string.Empty;
            size = 0;

            if (string.IsNullOrWhiteSpace(url) || url.Length > 2048) return false;
            url = url.Trim();

            // Caso 1: video subido por nosotros (misma proteccion contra path traversal que las imagenes)
            if (url.StartsWith(VideoUrlPrefix, StringComparison.Ordinal))
            {
                var name = url.Substring(VideoUrlPrefix.Length);
                if (name.Length == 0 || Path.GetFileName(name) != name || name.Contains("..")) return false;

                var ext = Path.GetExtension(name).ToLowerInvariant();
                if (!VideoExtensions.Contains(ext)) return false;

                var info = new FileInfo(Path.Combine(VideosFolder, name));
                if (!info.Exists) return false;

                normalizedUrl = url;
                fileType = ext.TrimStart('.');
                size = info.Length;
                return true;
            }

            // Caso 2: enlace externo -> https obligatorio, sin credenciales, dominio en lista blanca
            if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return false;
            if (uri.Scheme != Uri.UriSchemeHttps || !string.IsNullOrEmpty(uri.UserInfo)) return false;

            var host = uri.Host.ToLowerInvariant();
            foreach (var (domain, provider) in ExternalVideoHosts)
            {
                if (host == domain || host.EndsWith("." + domain, StringComparison.Ordinal))
                {
                    normalizedUrl = uri.AbsoluteUri;
                    fileType = provider;
                    size = 0;
                    return true;
                }
            }
            return false;
        }

        private readonly IConfiguration _config;

        public PostsController(AppDbContext context, IWebHostEnvironment env, IConfiguration config)
        {
            _context = context;
            _env = env;
            _config = config;
        }

        // GET api/posts/feed?type=Image&gameId=1&page=1&pageSize=20  (publico, no requiere login)
        [HttpGet("feed")]
        public async Task<ActionResult<IEnumerable<PostDto>>> GetFeed(
            [FromQuery] string? type,
            [FromQuery] int? gameId,
            [FromQuery] int page = 1,
            [FromQuery] int pageSize = 20)
        {
            // Los mods viven solo en la seccion Mods (api/mods); nunca se mezclan en el feed.
            var query = _context.Posts.Where(p => p.Type != PostType.Mod);

            if (!string.IsNullOrEmpty(type))
            {
                if (!Enum.TryParse<PostType>(type, true, out var postType))
                    return BadRequest("Type invalido. Usa: Image, Video, Map, Guide.");
                if (postType == PostType.Mod)
                    return BadRequest("Los mods no forman parte del feed. Consultalos en GET api/mods.");
                query = query.Where(p => p.Type == postType);
            }

            if (gameId.HasValue)
                query = query.Where(p => p.GameId == gameId);

            var posts = await query
                .OrderByDescending(p => p.CreatedAt)
                .Skip((page - 1) * pageSize)
                .Take(pageSize)
                .Select(p => new PostDto
                {
                    Id = p.Id,
                    Type = p.Type.ToString(),
                    Title = p.Title,
                    Description = p.Description,
                    CreatedAt = p.CreatedAt,
                    User = new UserSummaryDto { Id = p.User.Id, Username = p.User.Username, AvatarUrl = p.User.AvatarUrl },
                    GameId = p.GameId,
                    GameName = p.Game != null ? p.Game.Name : null,
                    GroupId = p.GroupId,
                    IsSpoiler = p.IsSpoiler,
                    LikesCount = p.Likes.Count,
                    CommentsCount = p.Comments.Count,
                    DownloadsCount = p.Downloads.Count,
                    AverageRating = p.Ratings.Any() ? p.Ratings.Average(r => r.Stars) : 0,
                    FileUrls = p.Files.OrderBy(f => f.Order).Select(f => f.FileUrl).ToList(),
                    Tags = p.Tags.Select(t => t.Tag.Name).ToList()
                })
                .ToListAsync();

            return Ok(posts);
        }

        // GET api/posts/5  (publico)
        [HttpGet("{id}")]
        public async Task<ActionResult<PostDto>> GetById(int id)
        {
            var post = await GetPostDtoById(id);
            if (post == null) return NotFound();
            return Ok(post);
        }

        // POST api/posts/upload  (requiere login) -> form-data con el campo "file"
        [Authorize]
        [HttpPost("upload")]
        [RequestSizeLimit(MaxImageSizeBytes + 1_048_576)] // 10 MB + margen del multipart
        public async Task<IActionResult> UploadImage(IFormFile file)
        {
            if (file == null || file.Length == 0)
                return BadRequest("No se envio ningun archivo.");

            if (file.Length > MaxImageSizeBytes)
                return BadRequest("La imagen supera el limite de 10 MB.");

            var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
            if (!ImageExtensions.Contains(ext))
                return BadRequest("Extension no permitida. Usa .jpg, .jpeg, .png o .webp.");

            if (!await HasValidImageSignatureAsync(file, ext))
                return BadRequest("El contenido del archivo no corresponde a una imagen valida.");

            Directory.CreateDirectory(PostImagesFolder);

            var fileName = $"{Guid.NewGuid():N}{ext}";
            var fullPath = Path.Combine(PostImagesFolder, fileName);

            await using (var stream = new FileStream(fullPath, FileMode.Create))
            {
                await file.CopyToAsync(stream);
            }

            return Ok(new { url = $"{PostImagesUrlPrefix}{fileName}" });
        }

        // POST api/posts/upload-video  (requiere login) -> form-data con el campo "file" (.mp4 / .webm)
        // El limite de tamano se aplica en Program.cs (middleware) leyendo Uploads:MaxVideoSizeMB
        [Authorize]
        [HttpPost("upload-video")]
        public async Task<IActionResult> UploadVideo(IFormFile file)
        {
            if (file == null || file.Length == 0)
                return BadRequest("No se envio ningun archivo.");

            if (file.Length > MaxVideoSizeBytes)
                return BadRequest($"El video supera el limite de {MaxVideoSizeBytes / (1024 * 1024)} MB.");

            var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
            if (!VideoExtensions.Contains(ext))
                return BadRequest("Extension no permitida. Usa .mp4 o .webm.");

            if (!await HasValidVideoSignatureAsync(file, ext))
                return BadRequest("El contenido del archivo no corresponde a un video MP4/WebM valido.");

            Directory.CreateDirectory(VideosFolder);

            var fileName = $"{Guid.NewGuid():N}{ext}";
            var fullPath = Path.Combine(VideosFolder, fileName);

            await using (var stream = new FileStream(fullPath, FileMode.Create))
            {
                await file.CopyToAsync(stream);
            }

            return Ok(new { url = $"{VideoUrlPrefix}{fileName}" });
        }

        // POST api/posts  (requiere login; el autor sale del token, ya no del query string)
        [Authorize]
        [HttpPost]
        public async Task<ActionResult<PostDto>> Create(CreatePostDto dto)
        {
            if (!Enum.TryParse<PostType>(dto.Type, true, out var postType))
                return BadRequest("Type invalido. Usa: Image, Video, Map, Guide.");

            // Los mods se publican desde la seccion Mods, que valida version, juego y archivo.
            if (postType == PostType.Mod)
                return BadRequest("Los mods se publican desde la seccion Mods (POST api/mods).");

            if (dto.GameId.HasValue && !await _context.Games.AnyAsync(g => g.Id == dto.GameId.Value))
                return BadRequest("El juego indicado no existe.");

            var imageFiles = new List<PostFile>();
            if (dto.ImageUrls != null)
            {
                var order = 0;
                foreach (var url in dto.ImageUrls.Distinct())
                {
                    if (!TryResolveUploadedImage(url, out var fileType, out var size))
                        return BadRequest($"URL de imagen invalida: {url}");

                    imageFiles.Add(new PostFile { FileUrl = url, FileType = fileType, FileSize = size, Order = order++ });
                }
            }

            if (postType == PostType.Video)
            {
                if (dto.ImageUrls is { Count: > 0 })
                    return BadRequest("Un post de video no admite ImageUrls; usa VideoUrl.");

                if (string.IsNullOrWhiteSpace(dto.VideoUrl))
                    return BadRequest("Un post de video requiere VideoUrl.");

                if (!TryResolveVideo(dto.VideoUrl, out var videoUrl, out var videoType, out var videoSize))
                    return BadRequest("VideoUrl invalida. Usa un video subido (/uploads/videos/...) o un enlace https de YouTube, Twitch o Medal.tv.");

                imageFiles.Add(new PostFile { FileUrl = videoUrl, FileType = videoType, FileSize = videoSize, Order = 0 });
            }
            else if (!string.IsNullOrWhiteSpace(dto.VideoUrl))
            {
                return BadRequest("VideoUrl solo es valido cuando Type = Video.");
            }

            var post = new Post
            {
                UserId = CurrentUserId,
                Type = postType,
                Title = dto.Title,
                Description = dto.Description,
                GameId = dto.GameId,
                GroupId = dto.GroupId,
                IsSpoiler = dto.IsSpoiler,
                Files = imageFiles,
                CreatedAt = DateTime.UtcNow
            };

            _context.Posts.Add(post);
            await _context.SaveChangesAsync();

            if (dto.Tags != null && dto.Tags.Any())
            {
                foreach (var tagName in dto.Tags.Distinct())
                {
                    var tag = await _context.Tags.FirstOrDefaultAsync(t => t.Name == tagName);
                    if (tag == null)
                    {
                        tag = new Tag { Name = tagName };
                        _context.Tags.Add(tag);
                        await _context.SaveChangesAsync();
                    }
                    _context.PostTags.Add(new PostTag { PostId = post.Id, TagId = tag.Id });
                }
                await _context.SaveChangesAsync();
            }

            var result = await GetPostDtoById(post.Id);
            return CreatedAtAction(nameof(GetById), new { id = post.Id }, result);
        }

        // POST api/posts/5/files  (requiere login y ser el dueno del post)
        [Authorize]
        [HttpPost("{id}/files")]
        [RequestSizeLimit(MaxFileSizeBytes)]
        public async Task<IActionResult> UploadFile(int id, IFormFile file)
        {
            var post = await _context.Posts.FindAsync(id);
            if (post == null) return NotFound("Post no encontrado.");

            if (post.UserId != CurrentUserId)
                return Forbid();

            if (file == null || file.Length == 0)
                return BadRequest("No se envio ningun archivo.");

            if (file.Length > MaxFileSizeBytes)
                return BadRequest("El archivo supera el limite de 500 MB.");

            var ext = Path.GetExtension(file.FileName).ToLowerInvariant();
            if (!AllowedExtensions.Contains(ext))
                return BadRequest($"Extension no permitida: {ext}");

            var uploadsFolder = Path.Combine(_env.WebRootPath ?? "wwwroot", "uploads");
            Directory.CreateDirectory(uploadsFolder);

            var fileName = $"{Guid.NewGuid()}{ext}";
            var fullPath = Path.Combine(uploadsFolder, fileName);

            using (var stream = new FileStream(fullPath, FileMode.Create))
            {
                await file.CopyToAsync(stream);
            }

            var order = await _context.PostFiles.CountAsync(f => f.PostId == id);

            var postFile = new PostFile
            {
                PostId = id,
                FileUrl = $"/uploads/{fileName}",
                FileType = ext.TrimStart('.'),
                FileSize = file.Length,
                Order = order
            };

            _context.PostFiles.Add(postFile);
            await _context.SaveChangesAsync();

            return Ok(new { url = postFile.FileUrl, fileType = postFile.FileType, size = postFile.FileSize });
        }

        // DELETE api/posts/5  (requiere login y ser el dueno)
        [Authorize]
        [HttpDelete("{id}")]
        // 401 sin token, 404 si no existe, 403 si el post es de otro usuario, 204 si se borro.
        // Los registros hijos (likes, comentarios, ratings, descargas, reportes, tags, versiones
        // y PostFiles) se eliminan por cascade en BD; aqui ademas se limpian los archivos fisicos.
        public async Task<IActionResult> Delete(int id)
        {
            var post = await _context.Posts
                .Include(p => p.Files)
                .Include(p => p.Versions)
                .FirstOrDefaultAsync(p => p.Id == id);
            if (post == null) return NotFound("Publicacion no encontrada.");

            if (post.UserId != CurrentUserId)
                return StatusCode(StatusCodes.Status403Forbidden, "Solo el autor puede eliminar esta publicacion.");

            var urls = post.Files.Select(f => f.FileUrl)
                .Concat(post.Versions.Select(v => v.FileUrl))
                .Distinct()
                .ToList();

            _context.Posts.Remove(post);
            await _context.SaveChangesAsync();

            // Solo despues de confirmar el borrado en BD; si un archivo falla no se rompe la operacion.
            await DeleteUnreferencedLocalFilesAsync(urls);
            return NoContent();
        }

        // Borra del disco los archivos subidos (uploads/posts, uploads/videos, uploads/) que ya
        // no usa ninguna otra publicacion. Los enlaces externos (YouTube, etc.) se ignoran.
        private async Task DeleteUnreferencedLocalFilesAsync(IEnumerable<string> urls)
        {
            var webRoot = _env.WebRootPath ?? Path.Combine(_env.ContentRootPath, "wwwroot");
            var uploadsRoot = Path.GetFullPath(Path.Combine(webRoot, "uploads"));

            foreach (var url in urls)
            {
                if (string.IsNullOrWhiteSpace(url) || !url.StartsWith("/uploads/", StringComparison.Ordinal))
                    continue;

                // Evita path traversal: la ruta resuelta debe quedar dentro de wwwroot/uploads
                var relative = url.Substring("/uploads/".Length).Replace('/', Path.DirectorySeparatorChar);
                var fullPath = Path.GetFullPath(Path.Combine(uploadsRoot, relative));
                if (!fullPath.StartsWith(uploadsRoot + Path.DirectorySeparatorChar, StringComparison.Ordinal))
                    continue;

                // Otro post podria referenciar la misma URL
                var stillUsed = await _context.PostFiles.AnyAsync(f => f.FileUrl == url)
                                || await _context.PostVersions.AnyAsync(v => v.FileUrl == url);
                if (stillUsed) continue;

                try { if (System.IO.File.Exists(fullPath)) System.IO.File.Delete(fullPath); }
                catch (IOException) { /* archivo en uso: se queda en disco, el post ya no existe */ }
                catch (UnauthorizedAccessException) { }
            }
        }

        // ---------- Helper: trae un post CON todas sus relaciones cargadas ----------
        private async Task<PostDto?> GetPostDtoById(int id)
        {
            var post = await _context.Posts
                .Include(p => p.User)
                .Include(p => p.Game)
                .Include(p => p.Files)
                .Include(p => p.Likes)
                .Include(p => p.Comments)
                .Include(p => p.Downloads)
                .Include(p => p.Ratings)
                .Include(p => p.Tags).ThenInclude(pt => pt.Tag)
                .FirstOrDefaultAsync(p => p.Id == id);

            return post == null ? null : MapToDto(post);
        }

        private static PostDto MapToDto(Post p) => new PostDto
        {
            Id = p.Id,
            Type = p.Type.ToString(),
            Title = p.Title,
            Description = p.Description,
            CreatedAt = p.CreatedAt,
            User = new UserSummaryDto { Id = p.User.Id, Username = p.User.Username, AvatarUrl = p.User.AvatarUrl },
            GameId = p.GameId,
            GameName = p.Game != null ? p.Game.Name : null,
            GroupId = p.GroupId,
            IsSpoiler = p.IsSpoiler,
            LikesCount = p.Likes.Count,
            CommentsCount = p.Comments.Count,
            DownloadsCount = p.Downloads.Count,
            AverageRating = p.Ratings.Any() ? p.Ratings.Average(r => r.Stars) : 0,
            FileUrls = p.Files.OrderBy(f => f.Order).Select(f => f.FileUrl).ToList(),
            Tags = p.Tags.Select(t => t.Tag.Name).ToList()
        };
    }
}