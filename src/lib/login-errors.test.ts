import { describe, it, expect } from "vitest";
import { loginErrorMessage } from "./login-errors";

describe("loginErrorMessage", () => {
  it("kredensial salah", () => {
    expect(loginErrorMessage({ message: "Invalid login credentials" })).toBe(
      "Email atau kata sandi tidak cocok. Silakan periksa kembali.",
    );
  });
  it("akun di-ban (code user_banned)", () => {
    expect(loginErrorMessage({ message: "whatever", code: "user_banned" })).toBe(
      "Akun dinonaktifkan. Hubungi admin.",
    );
  });
  it("akun di-ban (pesan 'User is banned')", () => {
    expect(loginErrorMessage({ message: "User is banned" })).toBe("Akun dinonaktifkan. Hubungi admin.");
  });
  it("error lain diteruskan", () => {
    expect(loginErrorMessage({ message: "Network down" })).toBe("Network down");
  });
});
