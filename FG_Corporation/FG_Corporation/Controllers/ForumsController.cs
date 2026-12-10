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
    public class ForumsController : ApiControllerBase
    {
        private const int MaxContent = 2000;
        private readonly AppDbContext _context;

        public ForumsController(AppDbContext context)
        {
            _context = context;
        }

        // GET api/forums/categories  (publico)
        [HttpGet("categories")]
        public async Task<ActionResult<IEnumerable<ForumCategoryDto>>> GetCategories()
        {
            // No hay endpoint para crear categorias: si la tabla esta vacia se siembran unas basicas.
            if (!await _context.ForumCategories.AnyAsync())
            {
                _context.ForumCategories.AddRange(
                    new ForumCategory { Name = "General", Description = "Conversaciones libres de la comunidad." },
                    new ForumCategory { Name = "Ayuda", Description = "Preguntas, dudas y soporte tecnico." },
                    new ForumCategory { Name = "Mods", Description = "Todo sobre mods, mapas y recursos." },
                    new ForumCategory { Name = "Servidores", Description = "Busca jugadores y comparte tu servidor." });
                await _context.SaveChangesAsync();
            }

            var categories = await _context.ForumCategories
                .OrderBy(c => c.Id)
                .Select(c => new ForumCategoryDto
                {
                    Id = c.Id,
                    Name = c.Name,
                    Description = c.Description,
                    ThreadsCount = c.Threads.Count
                })
                .ToListAsync();

            return Ok(categories);
        }

        // GET api/forums/threads?categoryId=1  (publico)
        [HttpGet("threads")]
        public async Task<ActionResult<IEnumerable<ForumThreadDto>>> GetThreads([FromQuery] int? categoryId)
        {
            var query = _context.ForumThreads.AsQueryable();
            if (categoryId.HasValue) query = query.Where(t => t.CategoryId == categoryId);

            var threads = await query
                .Select(t => new ForumThreadDto
                {
                    Id = t.Id,
                    CategoryId = t.CategoryId,
                    CategoryName = t.Category.Name,
                    Title = t.Title,
                    CreatedAt = t.CreatedAt,
                    RepliesCount = t.Replies.Count > 0 ? t.Replies.Count - 1 : 0,
                    LastActivityAt = t.Replies.Any() ? t.Replies.Max(r => r.CreatedAt) : t.CreatedAt,
                    User = new UserSummaryDto { Id = t.User.Id, Username = t.User.Username, AvatarUrl = t.User.AvatarUrl }
                })
                .OrderByDescending(t => t.LastActivityAt)
                .ToListAsync();

            return Ok(threads);
        }

        // GET api/forums/threads/5  (publico)
        [HttpGet("threads/{id}")]
        public async Task<ActionResult<ForumThreadDetailDto>> GetThread(int id)
        {
            var thread = await _context.ForumThreads
                .Where(t => t.Id == id)
                .Select(t => new ForumThreadDetailDto
                {
                    Id = t.Id,
                    CategoryId = t.CategoryId,
                    CategoryName = t.Category.Name,
                    Title = t.Title,
                    CreatedAt = t.CreatedAt,
                    User = new UserSummaryDto { Id = t.User.Id, Username = t.User.Username, AvatarUrl = t.User.AvatarUrl },
                    Posts = t.Replies
                        .OrderBy(r => r.CreatedAt).ThenBy(r => r.Id)
                        .Select(r => new ForumReplyDto
                        {
                            Id = r.Id,
                            Content = r.Content,
                            CreatedAt = r.CreatedAt,
                            User = new UserSummaryDto { Id = r.User.Id, Username = r.User.Username, AvatarUrl = r.User.AvatarUrl }
                        }).ToList()
                })
                .FirstOrDefaultAsync();

            if (thread == null) return NotFound("El tema no existe.");

            thread.RepliesCount = Math.Max(0, thread.Posts.Count - 1);
            thread.LastActivityAt = thread.Posts.Count > 0 ? thread.Posts[^1].CreatedAt : thread.CreatedAt;
            return Ok(thread);
        }

        // POST api/forums/threads
        // El modelo ForumThread no guarda texto: el mensaje inicial se guarda como la primera ForumReply del autor.
        [Authorize]
        [HttpPost("threads")]
        public async Task<ActionResult<ForumThreadDto>> CreateThread(CreateForumThreadDto dto)
        {
            var title = (dto.Title ?? string.Empty).Trim();
            if (title.Length == 0) return BadRequest("El titulo es obligatorio.");
            if (title.Length > 150) return BadRequest("El titulo no puede pasar de 150 caracteres.");

            var content = (dto.Content ?? string.Empty).Trim();
            if (content.Length == 0) return BadRequest("El mensaje es obligatorio.");
            if (content.Length > MaxContent) return BadRequest($"El mensaje no puede pasar de {MaxContent} caracteres.");

            var category = await _context.ForumCategories.FindAsync(dto.CategoryId);
            if (category == null) return BadRequest("La categoria no existe.");

            var now = DateTime.UtcNow;
            var thread = new ForumThread
            {
                CategoryId = category.Id,
                UserId = CurrentUserId,
                Title = title,
                CreatedAt = now
            };
            thread.Replies.Add(new ForumReply { UserId = CurrentUserId, Content = content, CreatedAt = now });

            _context.ForumThreads.Add(thread);
            await _context.SaveChangesAsync();

            var author = await _context.Users.FindAsync(CurrentUserId);

            return Ok(new ForumThreadDto
            {
                Id = thread.Id,
                CategoryId = category.Id,
                CategoryName = category.Name,
                Title = thread.Title,
                CreatedAt = thread.CreatedAt,
                RepliesCount = 0,
                LastActivityAt = thread.CreatedAt,
                User = new UserSummaryDto { Id = author!.Id, Username = author.Username, AvatarUrl = author.AvatarUrl }
            });
        }

        // POST api/forums/threads/5/replies
        [Authorize]
        [HttpPost("threads/{id}/replies")]
        public async Task<ActionResult<ForumReplyDto>> Reply(int id, CreateForumReplyDto dto)
        {
            var content = (dto.Content ?? string.Empty).Trim();
            if (content.Length == 0) return BadRequest("Escribe una respuesta.");
            if (content.Length > MaxContent) return BadRequest($"La respuesta no puede pasar de {MaxContent} caracteres.");

            var exists = await _context.ForumThreads.AnyAsync(t => t.Id == id);
            if (!exists) return NotFound("El tema no existe.");

            var reply = new ForumReply
            {
                ThreadId = id,
                UserId = CurrentUserId,
                Content = content,
                CreatedAt = DateTime.UtcNow
            };
            _context.ForumReplies.Add(reply);
            await _context.SaveChangesAsync();

            var author = await _context.Users.FindAsync(CurrentUserId);

            return Ok(new ForumReplyDto
            {
                Id = reply.Id,
                Content = reply.Content,
                CreatedAt = reply.CreatedAt,
                User = new UserSummaryDto { Id = author!.Id, Username = author.Username, AvatarUrl = author.AvatarUrl }
            });
        }

        // DELETE api/forums/threads/5  (requiere login y ser el autor del tema)
        [Authorize]
        [HttpDelete("threads/{id}")]
        // 401 sin token, 404 si no existe, 403 si el tema es de otro usuario, 204 si se borro.
        // Las respuestas (ForumReply) se eliminan por cascade en BD (FK ThreadId = Cascade).
        public async Task<IActionResult> DeleteThread(int id)
        {
            var thread = await _context.ForumThreads.FirstOrDefaultAsync(t => t.Id == id);
            if (thread == null) return NotFound("El tema no existe.");

            if (thread.UserId != CurrentUserId)
                return StatusCode(StatusCodes.Status403Forbidden, "Solo el autor puede eliminar este tema.");

            _context.ForumThreads.Remove(thread);
            await _context.SaveChangesAsync();
            return NoContent();
        }
    }
}
