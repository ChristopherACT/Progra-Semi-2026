using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using webapp.Models;

[Route("api/[controller]")]
[ApiController]
public class MateriasController : ControllerBase
{
    private readonly MyDbContext _context;
    public MateriasController(MyDbContext context)
    {
        _context = context;
    }

    // GET: api/Materias
    [HttpGet]
    public async Task<ActionResult<IEnumerable<Materia>>> GetMateria()
    {
        return await _context.Materias.ToListAsync();
    }

    // GET: api/Materias/buscar
    [HttpGet("buscar")]
    public async Task<ActionResult<IEnumerable<Materia>>> BuscarMateria([FromQuery] MateriaBusquedaParametros parametros)
    {
        var consulta = _context.Materias.AsQueryable();
        if (!string.IsNullOrEmpty(parametros.buscar))
        {
            var buscar = parametros.buscar;
            //busca por nombre y, si no hay coincidencias, por codigo (numerico)
            var porNombre = consulta.Where(materia => materia.nombre.Contains(buscar));
            consulta = await porNombre.AnyAsync()
                ? porNombre
                : consulta.Where(materia => materia.codigo.ToString().Contains(buscar));
        }
        return await consulta.ToListAsync();
    }

    // GET: api/Materias/5
    [HttpGet("{idmateria}")]
    public async Task<ActionResult<Materia>> GetMateria(int idmateria)
    {
        var materia = await _context.Materias.FindAsync(idmateria);

        if (materia == null)
        {
            return NotFound();
        }

        return materia;
    }

    // PUT: api/Materias/5
    // To protect from overposting attacks, see https://go.microsoft.com/fwlink/?linkid=2123754
    [HttpPut("{idmateria}")]
    public async Task<IActionResult> PutMateria(int idmateria, Materia materia)
    {
        if (idmateria != materia.idMateria)
        {
            return BadRequest();
        }

        _context.Entry(materia).State = EntityState.Modified;

        try
        {
            await _context.SaveChangesAsync();
        }
        catch (DbUpdateConcurrencyException)
        {
            if (!MateriaExists(idmateria))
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

    // POST: api/Materias
    // To protect from overposting attacks, see https://go.microsoft.com/fwlink/?linkid=2123754
    [HttpPost]
    public async Task<ActionResult<Materia>> PostMateria(Materia materia)
    {
        _context.Materias.Add(materia);
        await _context.SaveChangesAsync();

        return CreatedAtAction("GetMateria", new { idmateria = materia.idMateria }, materia);
    }

    // DELETE: api/Materias/5
    [HttpDelete("{idmateria}")]
    public async Task<IActionResult> DeleteMateria(int idmateria)
    {
        var materia = await _context.Materias.FindAsync(idmateria);
        if (materia == null)
        {
            return NotFound();
        }

        _context.Materias.Remove(materia);
        await _context.SaveChangesAsync();

        return NoContent();
    }

    private bool MateriaExists(int idmateria)
    {
        return _context.Materias.Any(e => e.idMateria == idmateria);
    }
}
