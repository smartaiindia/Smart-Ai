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
        { status: "error", error: error instanceof Error && error.name === "TimeoutError"
          ? "The upstream service timed out. Please try again."
          : error instanceof Error ? error.message : "An unexpected server error occurred." },
        { status: error instanceof Error && error.name === "TimeoutError" ? 502 : 500 },
      );
    }
  };
}

export function methodNotAllowed() {
  return NextResponse.json({ status: "error", error: "Method not allowed." }, { status: 405 });
}
