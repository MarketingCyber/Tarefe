import type { Locale } from "@/lib/taxonomy";

/** The notice sent after a password was changed with a "forgot password" code. */
export function passwordChangedEmail(locale: Locale) {
  return {
    fa: {
      subject: "رمز عبور حساب تعرفه‌ات عوض شد",
      heading: "رمز عبورت عوض شد",
      body: "رمز عبور حساب تعرفه‌ات همین الان با کد ایمیلی عوض شد.",
      note: "اگر کار خودت نبود، فوراً به مدیر تعرفه خبر بده.",
    },
    de: {
      subject: "Ihr Tarefe-Passwort wurde geändert",
      heading: "Passwort geändert",
      body: "Das Passwort Ihres Tarefe-Kontos wurde gerade mit einem E-Mail-Code geändert.",
      note: "Das waren nicht Sie? Informieren Sie sofort die Tarefe-Leitung.",
    },
    ru: {
      subject: "Пароль вашего аккаунта Tarefe изменён",
      heading: "Пароль изменён",
      body: "Пароль вашего аккаунта Tarefe только что изменён с помощью кода из письма.",
      note: "Если это были не вы, сразу сообщите руководству Tarefe.",
    },
  }[locale];
}
