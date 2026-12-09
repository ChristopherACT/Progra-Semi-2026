using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace FG_Corporation.Migrations
{
    /// <inheritdoc />
    public partial class AgregarIsSpoilerAPosts : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "IsSpoiler",
                table: "Posts",
                type: "bit",
                nullable: false,
                defaultValue: false);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "IsSpoiler",
                table: "Posts");
        }
    }
}
