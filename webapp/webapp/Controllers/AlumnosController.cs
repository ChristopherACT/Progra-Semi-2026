using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using webapp.Models;

[Route("api/[controller]")]
[ApiController]
public class AlumnosController : ControllerBase
{
    private readonly MyDbContext _context;
    public AlumnosController(MyDbContext context)
    {
        _context = context;
    }

    // GET: api/Alumnos
    [HttpGet]
    public async Task<ActionResult<IEnumerable<Alumno>>> GetAlumno()
    {
        return await _context.Alumnos.ToListAsync();
    }

    // GET: api/Alumnos/buscar
    [HttpGet("buscar")]
    public async Task<ActionResult<IEnumerable<Alumno>>> BuscarAlumno([FromQuery] AlumnoBusquedaParametros parametros)
    {
        var consulta = _context.Alumnos.AsQueryable();
        if (!string.IsNullOrEmpty(parametros.buscar))
        {
            var buscar = parametros.buscar;
            //busca por nombre y, si no hay coincidencias, por codigo
            var porNombre = consulta.Where(alumno => alumno.nombre.Contains(buscar));
            consulta = await porNombre.AnyAsync() ? porNombre : consulta.Where(alumno => alumno.codigo.Contains(buscar));
        }
        return await consulta.ToListAsync();
    }

    // GET: api/Alumnos/5
    [HttpGet("{idalumno}")]
    public async Task<ActionResult<Alumno>> GetAlumno(int idalumno)
    {
        var alumno = await _context.Alumnos.FindAsync(idalumno);

        if (alumno == null)
        {
            return NotFound();
        }

        return alumno;
    }

    // PUT: api/Alumnos/5
    // To protect from overposting attacks, see https://go.microsoft.com/fwlink/?linkid=2123754
    [HttpPut("{idalumno}")]
    public async Task<IActionResult> PutAlumno(int idalumno, Alumno alumno)
    {
        if (idalumno != alumno.idAlumno)
        {
            return BadRequest();
        }

        _context.Entry(alumno).State = EntityState.Modified;

        try
        {
            await _context.SaveChangesAsync();
        }
        catch (DbUpdateConcurrencyException)
        {
            if (!AlumnoExists(idalumno))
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

    // POST: api/Alumnos
    // To protect from overposting attacks, see https://go.microsoft.com/fwlink/?linkid=2123754
    [HttpPost]
    public async Task<ActionResult<Alumno>> PostAlumno(Alumno alumno)
    {
        _context.Alumnos.Add(alumno);
        await _context.SaveChangesAsync();

        return CreatedAtAction("GetAlumno", new { idalumno = alumno.idAlumno }, alumno);
    }

    // DELETE: api/Alumnos/5
    [HttpDelete("{idalumno}")]
    public async Task<IActionResult> DeleteAlumno(int idalumno)
    {
        var alumno = await _context.Alumnos.FindAsync(idalumno);
        if (alumno == null)
        {
            return NotFound();
        }

        _context.Alumnos.Remove(alumno);
        await _context.SaveChangesAsync();

        return NoContent();
    }

    private bool AlumnoExists(int idalumno)
    {
        return _context.Alumnos.Any(e => e.idAlumno == idalumno);
    }
}
