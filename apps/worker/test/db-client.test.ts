import { describe, expect, it } from "vitest";
import { isConnectionError } from "../src/db/client";

describe("falhas de conexão com o banco", () => {
  it("reconhece queda de conexão e não confunde com erro de SQL", () => {
    expect(isConnectionError(Object.assign(new Error("read ECONNRESET"), { code: "ECONNRESET" }))).toBe(true);
    expect(isConnectionError(new Error("Connection terminated unexpectedly"))).toBe(true);
    expect(isConnectionError({ code: "57P01", message: "terminating connection due to administrator command" })).toBe(true);
    expect(isConnectionError(Object.assign(new Error("getaddrinfo EAI_AGAIN host"), { code: "EAI_AGAIN" }))).toBe(true);
    expect(isConnectionError({ code: "23505", message: "duplicate key value violates unique constraint" })).toBe(false);
    expect(isConnectionError(new Error('syntax error at or near "selec"'))).toBe(false);
    expect(isConnectionError(null)).toBe(false);
  });
});
