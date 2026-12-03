using Microsoft.EntityFrameworkCore;
namespace webapp.Models
{
    public class MyDbContext : DbContext
    {
        public MyDbContext() { }
        public MyDbContext(DbContextOptions<MyDbContext> options) : base(options) { }
        public DbSet<Alumno> Alumnos { get; set; }
        public DbSet<Materia> Materias { get; set; }
        public DbSet<Docente> Docentes { get; set; }
        public DbSet<Periodo> Periodos { get; set; }
        public DbSet<Matricula> Matriculas { get; set; }
        protected override void OnModelCreating(ModelBuilder modelBuilder)
        {
            base.OnModelCreating(modelBuilder);
            //Nombres de tablas iguales a los del script SQL (TextFile.txt):
            //la tabla de matriculas se llama "matricula" y no "Matriculas".
            modelBuilder.Entity<Alumno>().ToTable("alumnos").HasKey(a=>a.idAlumno);
            modelBuilder.Entity<Materia>().ToTable("materias").HasKey(a=>a.idMateria);
            modelBuilder.Entity<Docente>().ToTable("docentes").HasKey(a=>a.idDocente);
            modelBuilder.Entity<Periodo>().ToTable("periodos").HasKey(a=>a.idPeriodo);
            modelBuilder.Entity<Matricula>().ToTable("matricula").HasKey(a=>a.idMatricula);

            //Las fechas se guardan como DATE y el periodo como CHAR(25), igual que en el script SQL
            modelBuilder.Entity<Periodo>().Property(p => p.fecha).HasColumnType("date");
            modelBuilder.Entity<Periodo>().Property(p => p.periodo).HasColumnType("char(25)");
            modelBuilder.Entity<Matricula>().Property(m => m.fecha).HasColumnType("date");

            //Relacion de matricula con alumnos
            modelBuilder.Entity<Matricula>()
                .HasOne(a=>a.Alumno)
                .WithMany(a=>a.Matriculas)
                .HasForeignKey(m=>m.idAlumno)
                .OnDelete(DeleteBehavior.Cascade);

            //Relacion de matricula con periodos
            modelBuilder.Entity<Matricula>()
                .HasOne(a => a.Periodo)
                .WithMany(a => a.Matriculas)
                .HasForeignKey(m => m.idPeriodo)
                .OnDelete(DeleteBehavior.Cascade);
        }
    }
}
