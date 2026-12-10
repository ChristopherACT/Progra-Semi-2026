using FG_Corporation.Data;
using FG_Corporation.Services;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.EntityFrameworkCore;
using Microsoft.IdentityModel.Tokens;
using System.Text;

var builder = WebApplication.CreateBuilder(args);

// Add services to the container.

builder.Services.AddControllers();

builder.Services.AddDbContext<AppDbContext>(options =>
    options.UseSqlServer(builder.Configuration.GetConnectionString("DefaultConnection")));

// ---------- JWT ----------
builder.Services.AddSingleton<TokenService>();

var jwtSection = builder.Configuration.GetSection("Jwt");
var jwtSecret = jwtSection["Secret"] ?? throw new InvalidOperationException("Falta Jwt:Secret en appsettings.json");

builder.Services.AddAuthentication(options =>
{
    options.DefaultAuthenticateScheme = JwtBearerDefaults.AuthenticationScheme;
    options.DefaultChallengeScheme = JwtBearerDefaults.AuthenticationScheme;
})
.AddJwtBearer(options =>
{
    options.TokenValidationParameters = new TokenValidationParameters
    {
        ValidateIssuer = true,
        ValidateAudience = true,
        ValidateLifetime = true,
        ValidateIssuerSigningKey = true,
        ValidIssuer = jwtSection["Issuer"] ?? "FG_Corporation",
        ValidAudience = jwtSection["Audience"] ?? "FG_Corporation",
        IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwtSecret))
    };
});

builder.Services.AddAuthorization();
// --------------------------

builder.Services.AddOpenApi();
builder.Services.AddEndpointsApiExplorer();

// Swagger con soporte para el boton "Authorize" (para pegar el token Bearer)
builder.Services.AddSwaggerGen(options =>
{
    options.AddSecurityDefinition("Bearer", new Microsoft.OpenApi.OpenApiSecurityScheme
    {
        Name = "Authorization",
        Type = Microsoft.OpenApi.SecuritySchemeType.Http,
        Scheme = "Bearer",
        BearerFormat = "JWT",
        In = Microsoft.OpenApi.ParameterLocation.Header,
        Description = "Pega SOLO el token (sin la palabra 'Bearer' adelante)."
    });
    options.AddSecurityRequirement(document => new Microsoft.OpenApi.OpenApiSecurityRequirement
    {
        [new Microsoft.OpenApi.OpenApiSecuritySchemeReference("Bearer")] = new List<string>()
    });
});

// ---------- Limite de videos (configurable) ----------
var maxVideoBytes = (builder.Configuration.GetValue<long?>("Uploads:MaxVideoSizeMB") ?? 100) * 1024 * 1024;
// Limite de archivos de mods (.zip/.rar/.7z), configurable con Uploads:MaxModSizeMB (200 MB por defecto)
var maxModBytes = (builder.Configuration.GetValue<long?>("Uploads:MaxModSizeMB") ?? 200) * 1024 * 1024;

// Multipart: el default es 128 MB. Se sube solo si el limite de video o de mods lo requiere.
builder.Services.Configure<FormOptions>(o =>
    o.MultipartBodyLengthLimit = Math.Max(o.MultipartBodyLengthLimit, Math.Max(maxVideoBytes, maxModBytes) + 1_048_576));

var app = builder.Build();

// Configure the HTTP request pipeline.
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.UseSwagger();
    app.UseSwaggerUI();
}

app.UseDefaultFiles();   // permite abrir la raiz (/) y que cargue wwwroot/index.html
// .rar y .7z no estan en el mapa de tipos por defecto: sin esto /uploads/mods/*.rar|7z daria 404.
var contentTypes = new Microsoft.AspNetCore.StaticFiles.FileExtensionContentTypeProvider();
contentTypes.Mappings[".rar"] = "application/vnd.rar";
contentTypes.Mappings[".7z"] = "application/x-7z-compressed";
app.UseStaticFiles(new StaticFileOptions { ContentTypeProvider = contentTypes });
app.UseHttpsRedirection();

// Kestrel limita el body a 30 MB por defecto. Se amplia SOLO para upload-video.
// Tiene que ser middleware: dentro de la accion ya seria tarde, porque IFormFile se enlaza antes.
app.Use(async (ctx, next) =>
{
    if (ctx.Request.Path.StartsWithSegments("/api/posts/upload-video"))
    {
        var feature = ctx.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (feature is { IsReadOnly: false })
            feature.MaxRequestBodySize = maxVideoBytes + 1_048_576;
    }
    else if (ctx.Request.Path.StartsWithSegments("/api/mods/upload"))
    {
        var feature = ctx.Features.Get<IHttpMaxRequestBodySizeFeature>();
        if (feature is { IsReadOnly: false })
            feature.MaxRequestBodySize = maxModBytes + 1_048_576;
    }
    await next();
});

app.UseAuthentication();   // <-- IMPORTANTE: va ANTES de UseAuthorization
app.UseAuthorization();

app.MapControllers();

app.Run();
