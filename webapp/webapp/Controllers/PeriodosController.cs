using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using webapp.Models;

[Route("api/[controller]")]
[ApiController]
public class PeriodosController : ControllerBase
{
    private readonly MyDbContext _context;
    public PeriodosController(MyDbContext context)
    {
        _context = context;
    }

    // GET: api/Periodos
    [HttpGet]
    public async Task<ActionResult<IEnumerable<Periodo>>> GetPeriodo()
    {
        return await _context.Periodos.ToListAsync();
    }

    // GET: api/Periodos/buscar
    [HttpGet("buscar")]
    public async Task<ActionResult<IEnumerable<Periodo>>> BuscarPeriodo([FromQuery] PeriodoBusquedaParametro parametros)
    {
        var consulta = _context.Periodos.AsQueryable();
        if (!string.IsNullOrEmpty(parametros.buscar))
        {
            var buscar = parametros.buscar;
            //busca por nombre de periodo y, si no hay coincidencias, por fecha (yyyy-MM-dd o dd/MM/yyyy)
            var porNombre = consulta.Where(periodo => periodo.periodo.Contains(buscar));
            if (await porNombre.AnyAsync())
            {
                return await porNombre.ToListAsync();
            }
            var todos = await consulta.ToListAsync();
            return todos.Where(periodo =>
                periodo.fecha.ToString("yyyy-MM-dd").Contains(buscar) ||
                periodo.fecha.ToString("dd/MM/yyyy").Contains(buscar)).ToList();
        }
        return await consulta.ToListAsync();
    }

    // GET: api/Periodos/5
    [HttpGet("{idperiodo}")]
    public async Task<ActionResult<Periodo>> GetPeriodo(int idperiodo)
    {
        var periodo = await _context.Periodos.FindAsync(idperiodo);

        if (periodo == null)
        {
            return NotFound();
        }

        return periodo;
    }

    // PUT: api/Periodos/5
    // To protect from overposting attacks, see https://go.microsoft.com/fwlink/?linkid=2123754
    [HttpPut("{idperiodo}")]
    public async Task<IActionResult> PutPeriodo(int idperiodo, Periodo periodo)
    {
        if (idperiodo != periodo.idPeriodo)
        {
            return BadRequest();
        }

        _context.Entry(periodo).State = EntityState.Modified;

        try
        {
            await _context.SaveChangesAsync();
        }
        catch (DbUpdateConcurrencyException)
        {
            if (!PeriodoExists(idperiodo))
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

    // POST: api/Periodos
    // To protect from overposting attacks, see https://go.microsoft.com/fwlink/?linkid=2123754
    [HttpPost]
    public async Task<ActionResult<Periodo>> PostPeriodo(Periodo periodo)
    {
        _context.Periodos.Add(periodo);
        await _context.SaveChangesAsync();

        return CreatedAtAction("GetPeriodo", new { idperiodo = periodo.idPeriodo }, periodo);
    }

    // DELETE: api/Periodos/5
    [HttpDelete("{idperiodo}")]
    public async Task<IActionResult> DeletePeriodo(int idperiodo)
    {
        var periodo = await _context.Periodos.FindAsync(idperiodo);
        if (periodo == null)
        {
            return NotFound();
        }

        _context.Periodos.Remove(periodo);
        await _context.SaveChangesAsync();

        return NoContent();
    }

    private bool PeriodoExists(int idperiodo)
    {
        return _context.Periodos.Any(e => e.idPeriodo == idperiodo);
    }
}
