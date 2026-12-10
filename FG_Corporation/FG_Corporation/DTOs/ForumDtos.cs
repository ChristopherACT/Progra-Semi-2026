namespace FG_Corporation.DTOs
{
    public class ForumCategoryDto
    {
        public int Id { get; set; }
        public string Name { get; set; } = string.Empty;
        public string? Description { get; set; }
        public int ThreadsCount { get; set; }
    }

    public class ForumThreadDto
    {
        public int Id { get; set; }
        public int CategoryId { get; set; }
        public string CategoryName { get; set; } = string.Empty;
        public string Title { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
        // Respuestas sin contar el mensaje inicial
        public int RepliesCount { get; set; }
        public DateTime LastActivityAt { get; set; }
        public UserSummaryDto User { get; set; } = null!;
    }

    public class ForumReplyDto
    {
        public int Id { get; set; }
        public string Content { get; set; } = string.Empty;
        public DateTime CreatedAt { get; set; }
        public UserSummaryDto User { get; set; } = null!;
    }

    // Detalle de un tema: el primer mensaje (Posts[0]) es el contenido original del autor
    public class ForumThreadDetailDto : ForumThreadDto
    {
        public List<ForumReplyDto> Posts { get; set; } = new();
    }

    public class CreateForumThreadDto
    {
        public int CategoryId { get; set; }
        public string Title { get; set; } = string.Empty;
        public string Content { get; set; } = string.Empty;
    }

    public class CreateForumReplyDto
    {
        public string Content { get; set; } = string.Empty;
    }
}
