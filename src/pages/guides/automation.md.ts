import markdown from '../../lib/automation.md?raw';

export function GET() {
  return new Response(markdown, { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
}
