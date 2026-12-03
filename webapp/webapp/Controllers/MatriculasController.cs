using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using webapp.Models;

[Route("api/[controller]")]
[ApiController]
public class MatriculasController : ControllerBase
{
    private readonly MyDbContext _context;
    public MatriculasController(MyDbContext context)
    {
        _context = context;
    }

    // Consulta comun: matricula con los datos de su alumno y periodo
    private IQueryable<object> ConsultaMatriculas(IQueryable<Matricula> origen)
    {
        return origen.Select(m => new {
            m.idMatricula,
            m.idPeriodo,
            m.idAlumno,
            m.fecha,
            alumno = new
            {
                m.Alumno!.idAlumno,
                m.Alumno!.codigo,
                m.Alumno!.nombre,
                m.Alumno!.direccion,
                m.Alumno!.telefono,
                m.Alumno!.email,

            },
            periodo = new
            {
                m.Periodo!.idPeriodo,
                m.Periodo!.fecha,
                m.Periodo!.periodo,
            }
        });
    }

    // GET: api/Matriculas
    [HttpGet]
    public async Task<ActionResult<IEnumerable<object>>> GetMatricula()
    {
        return await ConsultaMatriculas(_context.Matriculas).ToListAsync();
    }

    // GET: api/Matriculas/buscar
    [HttpGet("buscar")]
    public async Task<ActionResult<IEnumerable<object>>> BuscarMatricula([FromQuery] MatriculaBusquedaParametros parametros)
    {
        var origen = _context.Matriculas.AsQueryable();
        if (!string.IsNullOrEmpty(parametros.buscar))
        {
            var buscar = parametros.buscar;
            //busca por nombre o codigo del alumno, o por la fecha de la matricula
            var porAlumno = origen.Where(m => m.Alumno!.nombre.Contains(buscar) || m.Alumno!.codigo.Contains(buscar));
            if (await porAlumno.AnyAsync())
            {
                return await ConsultaMatriculas(porAlumno).ToListAsync();
            }
            var todas = await _context.Matriculas.Include(m => m.Alumno).Include(m => m.Periodo).ToListAsync();
            return todas.Where(m =>
                m.fecha.ToString("yyyy-MM-dd").Contains(buscar) ||
                m.fecha.ToString("dd/MM/yyyy").Contains(buscar))
                .Select(m => (object)new {
                    m.idMatricula,
                    m.idPeriodo,
                    m.idAlumno,
                    m.fecha,
                    alumno = new
                    {
                        m.Alumno!.idAlumno,
                        m.Alumno!.codigo,
                        m.Alumno!.nombre,
                        m.Alumno!.direccion,
                        m.Alumno!.telefono,
                        m.Alumno!.email,
                    },
                    periodo = new
                    {
                        m.Periodo!.idPeriodo,
                        m.Periodo!.fecha,
                        m.Periodo!.periodo,
                    }
                }).ToList();
        }
        return await ConsultaMatriculas(origen).ToListAsync();
    }

    // GET: api/Matriculas/5
    [HttpGet("{idmatricula}")]
    public async Task<ActionResult<Matricula>> GetMatricula(int idmatricula)
    {
        var matricula = await _context.Matriculas.FindAsync(idmatricula);

        if (matricula == null)
        {
            return NotFound();
        }

        return matricula;
    }

    // PUT: api/Matriculas/5
    // To protect from overposting attacks, see https://go.microsoft.com/fwlink/?linkid=2123754
    [HttpPut("{idmatricula}")]
    public async Task<IActionResult> PutMatricula(int idmatricula, Matricula matricula)
    {
        if (idmatricula != matricula.idMatricula)
        {
            return BadRequest();
        }

        _context.Entry(matricula).State = EntityState.Modified;

        try
        {
            await _context.SaveChangesAsync();
        }
        catch (DbUpdateConcurrencyException)
        {
            if (!MatriculaExists(idmatricula))
            {
                return NotFound();
            }
            else
            {
                throw;
            }
        }

        return NoContent();
    }

    // POST: api/Matriculas
    // To protect from overposting attacks, see https://go.microsoft.com/fwlink/?linkid=2123754
    [HttpPost]
    public async Task<ActionResult<Matricula>> PostMatricula(Matricula matricula)
    {
        _context.Matriculas.Add(matricula);
        await _context.SaveChangesAsync();

        return CreatedAtAction("GetMatricula", new { idmatricula = matricula.idMatricula }, matricula);
    }

    // DELETE: api/Matriculas/5
    [HttpDelete("{idmatricula}")]
    public async Task<IActionResult> DeleteMatricula(int idmatricula)
    {
        var matricula = await _context.Matriculas.FindAsync(idmatricula);
        if (matricula == null)
        {
            return NotFound();
        }

        _context.Matriculas.Remove(matricula);
        await _context.SaveChangesAsync();

        return NoContent();
    }

    private bool MatriculaExists(int idmatricula)
    {
        return _context.Matriculas.Any(e => e.idMatricula == idmatricula);
    }
}
