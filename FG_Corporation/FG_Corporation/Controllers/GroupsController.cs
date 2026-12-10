using FG_Corporation.Data;
using FG_Corporation.DTOs;
using FG_Corporation.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using System.Security.Claims;

namespace FG_Corporation.Controllers
{
    [ApiController]
    [Route("api/[controller]")]
    public class GroupsController : ApiControllerBase
    {
        private readonly AppDbContext _context;

        public GroupsController(AppDbContext context)
        {
            _context = context;
        }

        // GET api/groups  (publico)
        [HttpGet]
        public async Task<ActionResult<IEnumerable<GroupDto>>> GetAll()
        {
            // Endpoint publico: si llega un token valido se marca la pertenencia, si no, userId = 0.
            var userId = int.TryParse(User.FindFirst(ClaimTypes.NameIdentifier)?.Value, out var uid) ? uid : 0;

            var groups = await _context.Groups
                .Select(g => new GroupDto
                {
                    Id = g.Id,
                    Name = g.Name,
                    Description = g.Description,
                    AvatarUrl = g.AvatarUrl,
                    Privacy = g.Privacy.ToString(),
                    MembersCount = g.Members.Count,
                    IsMember = userId != 0 && g.Members.Any(m => m.UserId == userId),
                    CreatedBy = new UserSummaryDto { Id = g.CreatedBy.Id, Username = g.CreatedBy.Username, AvatarUrl = g.CreatedBy.AvatarUrl }
                })
                .OrderByDescending(g => g.Id)
                .ToListAsync();

            return Ok(groups);
        }

        [Authorize]
        [HttpPost]
        public async Task<ActionResult<GroupDto>> Create(CreateGroupDto dto)
        {
            var name = (dto.Name ?? string.Empty).Trim();
            if (name.Length == 0) return BadRequest("El nombre del grupo es obligatorio.");
            if (name.Length > 100) return BadRequest("El nombre no puede pasar de 100 caracteres.");

            var description = string.IsNullOrWhiteSpace(dto.Description) ? null : dto.Description.Trim();
            if (description != null && description.Length > 500)
                return BadRequest("La descripcion no puede pasar de 500 caracteres.");

            var nameTaken = await _context.Groups.AnyAsync(g => g.Name.ToLower() == name.ToLower());
            if (nameTaken) return Conflict("Ya existe un grupo con ese nombre.");

            if (!Enum.TryParse<GroupPrivacy>(dto.Privacy, true, out var privacy))
                privacy = GroupPrivacy.Public;

            var group = new Group
            {
                CreatedById = CurrentUserId,
                Name = name,
                Description = description,
                AvatarUrl = Uri.TryCreate(dto.AvatarUrl, UriKind.Absolute, out var av) && av.Scheme == Uri.UriSchemeHttps && av.OriginalString.Length <= 500 ? av.OriginalString : null,
                Privacy = privacy,
                CreatedAt = DateTime.UtcNow
            };

            _context.Groups.Add(group);
            await _context.SaveChangesAsync();

            _context.GroupMembers.Add(new GroupMember { GroupId = group.Id, UserId = CurrentUserId, Role = GroupRole.Admin, JoinedAt = DateTime.UtcNow });
            await _context.SaveChangesAsync();

            var creator = await _context.Users.FindAsync(CurrentUserId);

            return Ok(new GroupDto
            {
                Id = group.Id,
                Name = group.Name,
                Description = group.Description,
                AvatarUrl = group.AvatarUrl,
                Privacy = group.Privacy.ToString(),
                MembersCount = 1,
                IsMember = true,
                CreatedBy = new UserSummaryDto { Id = creator!.Id, Username = creator.Username, AvatarUrl = creator.AvatarUrl }
            });
        }

        [Authorize]
        [HttpPost("{id}/join")]
        public async Task<IActionResult> Join(int id)
        {
            var groupExists = await _context.Groups.AnyAsync(g => g.Id == id);
            if (!groupExists) return NotFound();

            var already = await _context.GroupMembers.AnyAsync(m => m.GroupId == id && m.UserId == CurrentUserId);
            if (already) return Conflict("Ya eres miembro de este grupo.");

            _context.GroupMembers.Add(new GroupMember { GroupId = id, UserId = CurrentUserId, Role = GroupRole.Member, JoinedAt = DateTime.UtcNow });
            await _context.SaveChangesAsync();
            return Ok();
        }

        [Authorize]
        [HttpDelete("{id}/leave")]
        public async Task<IActionResult> Leave(int id)
        {
            var member = await _context.GroupMembers.FirstOrDefaultAsync(m => m.GroupId == id && m.UserId == CurrentUserId);
            if (member == null) return NotFound();

            _context.GroupMembers.Remove(member);
            await _context.SaveChangesAsync();
            return NoContent();
        }

        // DELETE api/groups/5  (requiere login y ser el creador del grupo)
        [Authorize]
        [HttpDelete("{id}")]
        // 401 sin token, 404 si no existe, 403 si el grupo es de otro usuario, 204 si se borro.
        // Las membresias se eliminan por cascade en BD; las publicaciones y servidores del grupo
        // NO se borran: su GroupId pasa a null (FK = SetNull).
        public async Task<IActionResult> Delete(int id)
        {
            var group = await _context.Groups.FirstOrDefaultAsync(g => g.Id == id);
            if (group == null) return NotFound("El grupo no existe.");

            if (group.CreatedById != CurrentUserId)
                return StatusCode(StatusCodes.Status403Forbidden, "Solo el creador puede eliminar este grupo.");

            _context.Groups.Remove(group);
            await _context.SaveChangesAsync();
            return NoContent();
        }
    }
}

