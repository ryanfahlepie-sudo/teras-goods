export function GET(_request: Request): Response { return new Response(`not implemented ${_request.url}`, { status: 501 }); }
