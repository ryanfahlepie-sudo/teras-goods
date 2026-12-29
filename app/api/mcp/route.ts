export async function POST(_request: Request): Promise<Response> { return new Response(`not implemented ${_request.url}`, { status: 501 }); }
export function GET(): Response { return new Response(null, { status: 501 }); }
export const DELETE = GET;
