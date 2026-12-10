using FG_Corporation.Data;
using FG_Corporation.DTOs;
using FG_Corporation.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace FG_Corporation.Controllers
{
    // Chat directo entre dos usuarios (modelos Conversation / Message). Todo requiere login.
    [Authorize]
    [ApiController]
    [Route("api/[controller]")]
    public class ChatController : ApiControllerBase
    {
        private const int MaxContent = 1000;
        private const int MaxMessagesLoaded = 100;
        private readonly AppDbContext _context;

        public ChatController(AppDbContext context)
        {
            _context = context;
        }

        // Conversaciones del usuario `me`, ya proyectadas al DTO (opcionalmente solo una).
        private IQueryable<ConversationDto> ConversationsFor(int me, int? onlyId = null)
        {
            var query = _context.Conversations.Where(c => c.User1Id == me || c.User2Id == me);
            if (onlyId.HasValue) query = query.Where(c => c.Id == onlyId.Value);

            return query.Select(c => new ConversationDto
            {
                Id = c.Id,
                OtherUser = new UserSummaryDto
                {
                    Id = c.User1Id == me ? c.User2.Id : c.User1.Id,
                    Username = c.User1Id == me ? c.User2.Username : c.User1.Username,
                    AvatarUrl = c.User1Id == me ? c.User2.AvatarUrl : c.User1.AvatarUrl
                },
                LastMessage = c.Messages.OrderByDescending(m => m.SentAt).ThenByDescending(m => m.Id)
                    .Select(m => m.Content).FirstOrDefault(),
                LastMessageIsMine = c.Messages.OrderByDescending(m => m.SentAt).ThenByDescending(m => m.Id)
                    .Select(m => m.SenderId).FirstOrDefault() == me,
                LastMessageAt = c.Messages.Max(m => (DateTime?)m.SentAt) ?? c.CreatedAt,
                UnreadCount = c.Messages.Count(m => m.SenderId != me && m.ReadAt == null)
            });
        }

        // GET api/chat/conversations
        [HttpGet("conversations")]
        public async Task<ActionResult<IEnumerable<ConversationDto>>> GetConversations()
        {
            var list = await ConversationsFor(CurrentUserId).ToListAsync();
            return Ok(list.OrderByDescending(c => c.LastMessageAt));
        }

        // POST api/chat/conversations  { userId } o { username }
        // Abre la conversacion con ese usuario; si ya existia, la devuelve (no crea duplicados).
        [HttpPost("conversations")]
        public async Task<ActionResult<ConversationDto>> StartConversation(StartConversationDto dto)
        {
            var me = CurrentUserId;

            User? target;
            if (dto.UserId.HasValue && dto.UserId.Value > 0)
            {
                target = await _context.Users.FirstOrDefaultAsync(u => u.Id == dto.UserId.Value);
            }
            else
            {
                var username = (dto.Username ?? string.Empty).Trim();
                if (username.Length == 0) return BadRequest("Escribe el nombre de usuario.");
                if (username.Length > 50) return BadRequest("El nombre de usuario no puede pasar de 50 caracteres.");
                target = await _context.Users.FirstOrDefaultAsync(u => u.Username == username);
            }

            if (target == null) return NotFound("No existe un usuario con ese nombre.");
            if (target.Id == me) return BadRequest("No puedes abrir un chat contigo mismo.");

            var conversation = await _context.Conversations.FirstOrDefaultAsync(c =>
                (c.User1Id == me && c.User2Id == target.Id) || (c.User1Id == target.Id && c.User2Id == me));

            if (conversation == null)
            {
                conversation = new Conversation { User1Id = me, User2Id = target.Id, CreatedAt = DateTime.UtcNow };
                _context.Conversations.Add(conversation);
                await _context.SaveChangesAsync();
            }

            return Ok(await ConversationsFor(me, conversation.Id).FirstAsync());
        }

        // GET api/chat/conversations/5/messages
        // 404 si no existe, 403 si el usuario no participa. Devuelve los ultimos mensajes (orden cronologico)
        // y marca como leidos los que mando el otro usuario.
        [HttpGet("conversations/{id}/messages")]
        public async Task<ActionResult<IEnumerable<MessageDto>>> GetMessages(int id)
        {
            var me = CurrentUserId;
            var conversation = await _context.Conversations.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id);
            if (conversation == null) return NotFound("La conversacion no existe.");
            if (conversation.User1Id != me && conversation.User2Id != me)
                return StatusCode(StatusCodes.Status403Forbidden, "No participas en esta conversacion.");

            var unread = await _context.Messages
                .Where(m => m.ConversationId == id && m.SenderId != me && m.ReadAt == null)
                .ToListAsync();
            if (unread.Count > 0)
            {
                var now = DateTime.UtcNow;
                foreach (var m in unread) m.ReadAt = now;
                await _context.SaveChangesAsync();
            }

            var messages = await _context.Messages
                .Where(m => m.ConversationId == id)
                .OrderByDescending(m => m.SentAt).ThenByDescending(m => m.Id)
                .Take(MaxMessagesLoaded)
                .Select(m => new MessageDto
                {
                    Id = m.Id,
                    ConversationId = m.ConversationId,
                    Content = m.Content,
                    SentAt = m.SentAt,
                    ReadAt = m.ReadAt,
                    Sender = new UserSummaryDto { Id = m.Sender.Id, Username = m.Sender.Username, AvatarUrl = m.Sender.AvatarUrl }
                })
                .ToListAsync();

            messages.Reverse();
            return Ok(messages);
        }

        // POST api/chat/conversations/5/messages  { content }
        [HttpPost("conversations/{id}/messages")]
        public async Task<ActionResult<MessageDto>> SendMessage(int id, SendMessageDto dto)
        {
            var me = CurrentUserId;

            var content = (dto.Content ?? string.Empty).Trim();
            if (content.Length == 0) return BadRequest("Escribe un mensaje.");
            if (content.Length > MaxContent) return BadRequest($"El mensaje no puede pasar de {MaxContent} caracteres.");

            var conversation = await _context.Conversations.AsNoTracking().FirstOrDefaultAsync(c => c.Id == id);
            if (conversation == null) return NotFound("La conversacion no existe.");
            if (conversation.User1Id != me && conversation.User2Id != me)
                return StatusCode(StatusCodes.Status403Forbidden, "No participas en esta conversacion.");

            var message = new Message
            {
                ConversationId = id,
                SenderId = me,
                Content = content,
                SentAt = DateTime.UtcNow
            };
            _context.Messages.Add(message);
            await _context.SaveChangesAsync();

            var author = await _context.Users.FindAsync(me);

            return Ok(new MessageDto
            {
                Id = message.Id,
                ConversationId = id,
                Content = message.Content,
                SentAt = message.SentAt,
                ReadAt = null,
                Sender = new UserSummaryDto { Id = author!.Id, Username = author.Username, AvatarUrl = author.AvatarUrl }
            });
        }

        // DELETE api/chat/messages/5  (requiere login y ser el autor del mensaje)
        // 401 sin token, 404 si no existe, 403 si el mensaje es de otro usuario, 204 si se borro.
        [HttpDelete("messages/{id}")]
        public async Task<IActionResult> DeleteMessage(int id)
        {
            var message = await _context.Messages.FirstOrDefaultAsync(m => m.Id == id);
            if (message == null) return NotFound("El mensaje no existe.");

            if (message.SenderId != CurrentUserId)
                return StatusCode(StatusCodes.Status403Forbidden, "Solo el autor puede eliminar este mensaje.");

            _context.Messages.Remove(message);
            await _context.SaveChangesAsync();
            return NoContent();
        }
    }
}
