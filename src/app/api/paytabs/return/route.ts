import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const cartId = request.nextUrl.searchParams.get("cartId");
  return NextResponse.redirect(
    new URL(cartId ? `/checkout?enrollment=${encodeURIComponent(cartId)}` : "/dashboard", request.url)
  );
}

