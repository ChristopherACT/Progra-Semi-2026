namespace FG_Corporation.DTOs
{
    // Tarjeta / detalle de un mod. Por debajo es un Post (Type = Mod) + PostFile + PostVersion.
    public class ModDto
    {
        public int Id { get; set; }
        public string Title { get; set; } = string.Empty;
        public string? Description { get; set; }
        public DateTime CreatedAt { get; set; }
        public UserSummaryDto User { get; set; } = null!;
        public int? GameId { get; set; }
        public string? GameName { get; set; }

        public string? Version { get; set; }          // PostVersion mas reciente (v1.0, v1.1...)
        public string? InstallNotes { get; set; }     // PostVersion.Changelog
        public string? CoverUrl { get; set; }         // PostFile de tipo imagen (opcional)
        public string? FileUrl { get; set; }          // PostFile del mod (/uploads/mods/... o enlace https)
        public string? FileType { get; set; }         // zip, rar, 7z o link
        public long FileSize { get; set; }

        public int LikesCount { get; set; }
        public int CommentsCount { get; set; }
        public int DownloadsCount { get; set; }
        public int RatingsCount { get; set; }
        public double AverageRating { get; set; }
        public bool LikedByMe { get; set; }
        public List<string> Tags { get; set; } = new();
    }

    public class ModPageDto
    {
        public int Total { get; set; }
        public int Page { get; set; }
        public int PageSize { get; set; }
        public List<ModDto> Items { get; set; } = new();
    }

    public class ModTagDto
    {
        public string Name { get; set; } = string.Empty;
        public int Count { get; set; }
    }

    // Lo que el cliente manda para publicar un mod (los archivos se suben antes, aparte)
    public class CreateModDto
    {
        public string Title { get; set; } = string.Empty;
        public string? Description { get; set; }
        public int? GameId { get; set; }
        public string Version { get; set; } = string.Empty;
        public string? InstallNotes { get; set; }
        public List<string>? Tags { get; set; }

        // Portada opcional: URL devuelta por POST api/posts/upload ("/uploads/posts/xxxx.webp")
        public string? CoverUrl { get; set; }

        // Archivo del mod: URL devuelta por POST api/mods/upload ("/uploads/mods/xxxx.zip")
        // o un enlace https externo.
        public string FileUrl { get; set; } = string.Empty;
    }
}
