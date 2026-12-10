namespace FG_Corporation.DTOs
{
    // Una conversacion directa vista desde el usuario autenticado
    public class ConversationDto
    {
        public int Id { get; set; }
        // El otro participante (no el usuario autenticado)
        public UserSummaryDto OtherUser { get; set; } = null!;
        public string? LastMessage { get; set; }
        public bool LastMessageIsMine { get; set; }
        // Fecha del ultimo mensaje (o de creacion si todavia no hay mensajes)
        public DateTime LastMessageAt { get; set; }
        // Mensajes del otro usuario que el autenticado aun no leyo
        public int UnreadCount { get; set; }
    }

    public class MessageDto
    {
        public int Id { get; set; }
        public int ConversationId { get; set; }
        public string Content { get; set; } = string.Empty;
        public DateTime SentAt { get; set; }
        public DateTime? ReadAt { get; set; }
        public UserSummaryDto Sender { get; set; } = null!;
    }

    // Para abrir (o reutilizar) una conversacion: se manda UserId o Username
    public class StartConversationDto
    {
        public int? UserId { get; set; }
        public string? Username { get; set; }
    }

    public class SendMessageDto
    {
        public string Content { get; set; } = string.Empty;
    }
}
