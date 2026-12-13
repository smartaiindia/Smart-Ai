import { NextResponse } from "next/server";

type ApiHandler<Args extends unknown[]> = (...args: Args) => Promise<NextResponse>;

export function withApiErrors<Args extends unknown[]>(
  route: string,
  handler: ApiHandler<Args>,
): ApiHandler<Args> {
  return async (...args) => {
    try {
      return await handler(...args);
    } catch (error) {
      console.error(`Smart AI ${route} API request failed`, error);
      return NextResponse.json(
        { error: error instanceof Error ? error.message : "An unexpected server error occurred." },
        { status: 500 },
      );
    }
  };
}

export function methodNotAllowed() {
  return NextResponse.json({ error: "Method not allowed." }, { status: 405 });
}
