// Pure mapping of Supabase sign-in errors to Indonesian UI copy (client-safe).

export function loginErrorMessage(error: { message: string; code?: string }): string {
  if (error.code === "user_banned" || /user is banned/i.test(error.message)) {
    return "Akun dinonaktifkan. Hubungi admin.";
  }
  if (error.code === "invalid_credentials" || error.message === "Invalid login credentials") {
    return "Email atau kata sandi tidak cocok. Silakan periksa kembali.";
  }
  return error.message;
}
