// Verifies the Anthropic and Gemini tool-calling loops against a local mock API (no key or network needed),
// and that a failing LLM falls back to the local analyst.  Run: node tests/llm-adapters.test.js  (uses data/growth.db)
import http from 'node:http';
import { ensureSeeded } from '../server/seed.js';
let step = 0; const seen = [];
const srv = http.createServer((req, res) => { let b=''; req.on('data', d=>b+=d); req.on('end', () => {
  const body = b ? JSON.parse(b) : {}; seen.push({url:req.url, body});
  res.setHeader('content-type','application/json');
  if (req.url.startsWith('/v1/messages')) {
    const last = body.messages[body.messages.length-1];
    if (Array.isArray(last.content) && last.content[0].type==='tool_result') {
      const r = JSON.parse(last.content[0].content);
      return res.end(JSON.stringify({ stop_reason:'end_turn', content:[{type:'text', text:`Projected attendees ${r.totals.projected_attendees} vs goal ${r.target.attendee_goal}.`}] }));
    }
    return res.end(JSON.stringify({ stop_reason:'tool_use', content:[{type:'tool_use', id:'tu1', name:'get_overview', input:{edition:'AMD27'}}] }));
  }
  // gemini: simulate a retired model name -> 404, then ListModels discovery
  if (req.method === 'GET' && req.url.startsWith('/v1beta/models')) return res.end(JSON.stringify({ models: [
    { name: 'models/gemini-2.0-flash', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/gemini-3.0-flash', supportedGenerationMethods: ['generateContent', 'countTokens'] },
    { name: 'models/gemini-3.0-flash-lite', supportedGenerationMethods: ['generateContent'] },
    { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] } ] }));
  if (req.url.includes('gemini-2.5-flash')) { res.statusCode = 404; return res.end(JSON.stringify({ error: { code: 404, message: 'model not found' } })); }
  const last = body.contents[body.contents.length-1];
  if (last.parts[0].functionResponse) { const r=last.parts[0].functionResponse.response.result; return res.end(JSON.stringify({candidates:[{content:{role:'model',parts:[{text:`Gemini: ${r.campaigns.length} campaigns, worst ${r.campaigns.find(c=>c.health.verdict==='stop').id}`}]}}]})); }
  return res.end(JSON.stringify({candidates:[{content:{role:'model',parts:[{functionCall:{name:'get_campaign_metrics',args:{edition:'AMD27'}}}]}}]}));
});}).listen(3999);
process.env.ANTHROPIC_BASE_URL='http://localhost:3999'; process.env.GEMINI_BASE_URL='http://localhost:3999';
const { chat } = await import('../server/ai/agent.js');
await ensureSeeded();
process.env.ANTHROPIC_API_KEY='test'; process.env.LLM_PROVIDER='anthropic';
let r = await chat({ message:'Are we on track?', edition:'AMD27' }); console.log('anthropic:', r.mode, r.model, '|', r.answer, '| tools:', r.tool_calls.map(t=>t.tool), '| tools sent:', seen[0].body.tools.length);
process.env.LLM_PROVIDER='gemini'; process.env.GEMINI_API_KEY='test';
r = await chat({ message:'worst campaign?', edition:'AMD27' }); console.log('gemini:', r.mode, r.model, '|', r.answer, '| tools:', r.tool_calls.map(t=>t.tool));
process.env.ANTHROPIC_BASE_URL='http://localhost:1'; process.env.LLM_PROVIDER='anthropic';
r = await chat({ message:'Which campaign is underperforming?', edition:'AMD27' }); console.log('fallback:', r.mode, '|', (r.fallback_reason||'').slice(0,60), '|', r.answer.split('\n')[0]);
srv.close(); process.exit(0);
