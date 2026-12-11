import type { Metadata } from "next";
import Link from "next/link";
import { LOCALES, type Locale } from "@/lib/taxonomy";
import { getDictionary } from "@/lib/dictionary";
import { SimplePageHeader } from "@/components/layout/SimplePageHeader";
import { PasswordResetForm } from "@/components/auth/PasswordResetForm";

export function generateStaticParams() {
  return LOCALES.map((locale) => ({ locale }));
}

const TITLE: Record<Locale, { title: string; back: string }> = {
  fa: { title: "فراموشی رمز عبور", back: "بازگشت به صفحه ورود" },
  de: { title: "Passwort vergessen", back: "Zurück zur Anmeldung" },
  ru: { title: "Забыли пароль", back: "Назад ко входу" },
};

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  return { title: TITLE[locale as Locale].title, robots: { index: false } };
}

export default async function PasswordResetPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = raw as Locale;
  const dict = getDictionary(locale);
  const t = TITLE[locale];
  return (
    <div>
      <SimplePageHeader
        items={[{ label: dict.breadcrumbHome, href: `/${locale}` }, { label: dict.nav.login, href: `/${locale}/login` }, { label: t.title, href: `/${locale}/login/reset` }]}
        title={t.title}
      />
      <div className="container-page max-w-sm py-12">
        <PasswordResetForm locale={locale} />
        <p className="mt-5 text-center text-sm">
          <Link href={`/${locale}/login`} className="font-semibold text-purple-600 hover:underline">
            {t.back}
          </Link>
        </p>
      </div>
    </div>
  );
}
