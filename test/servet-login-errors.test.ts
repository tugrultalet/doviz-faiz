import { describe, expect, it } from "vitest";
import { loginErrorMessage } from "../servet/src/lib/authErrors.js";

describe("loginErrorMessage", () => {
  it("network failure returned as AuthRetryableFetchError", () => {
    expect(loginErrorMessage({ name: "AuthRetryableFetchError", status: 0 })).toBe("Bağlantı hatası, tekrar dene.");
    expect(loginErrorMessage({ name: "AuthError", status: 0 })).toBe("Bağlantı hatası, tekrar dene.");
  });
  it("real auth error", () => {
    expect(loginErrorMessage({ name: "AuthApiError", status: 400 })).toContain("E-posta veya şifre hatalı");
  });
  it("thrown exception", () => {
    expect(loginErrorMessage(new TypeError("Failed to fetch"))).toBe("Bağlantı hatası, tekrar dene.");
  });
});
