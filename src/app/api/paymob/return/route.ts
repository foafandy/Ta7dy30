import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const enrollmentId = request.nextUrl.searchParams.get("enrollment");
  return NextResponse.redirect(
    new URL(
      enrollmentId
        ? `/checkout?enrollment=${encodeURIComponent(enrollmentId)}`
        : "/dashboard",
      request.url
    )
  );
}
