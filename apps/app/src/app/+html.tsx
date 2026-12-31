import {
  ScrollViewStyleReset,
  useServerDocumentContext,
} from "expo-router/html";
import type { ReactNode } from "react";

import { destinationDefinitions } from "@guia-la/core/identity";
import { layoutCss } from "@guia-la/ui/layout";
import { themePresets } from "@guia-la/ui/theme/presets";

import { currentFixtureDestinationKey } from "@/data/destination";
import { langForPath } from "@/lib/html-lang";

/**
 * Static web HTML shell (PR #14 review): Expo Router's default shell
 * hard-codes <html lang="en">, which mislabeled every locale page and
 * contradicted the hreflang/og:locale metadata. The static renderer calls
 * this component per exported page with the matched route's pathname
 * (@expo/router-server prepareRenderContext), so the document language
 * follows the page's locale segment. Everything else mirrors the default
 * shell (expo-router/html + @expo/router-server Html), including the
 * server-document head/body nodes where generateMetadata output lands.
 */

interface RootHtmlProps {
  children?: ReactNode;
  pathname?: string;
}

export default function RootHtml({ children, pathname = "/" }: RootHtmlProps) {
  const { bodyAttributes, bodyNodes, headNodes, htmlAttributes } =
    useServerDocumentContext();
  const destinationId = currentFixtureDestinationKey();
  const destinationName =
    destinationDefinitions.find((d) => d.id === destinationId)?.name ??
    "guia.la";
  const colors = themePresets[destinationId].colors;
  return (
    <html lang={langForPath(pathname)} {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, shrink-to-fit=no"
        />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content={destinationName} />
        <meta
          name="theme-color"
          media="(prefers-color-scheme: light)"
          content={colors.light.primary}
        />
        <meta
          name="theme-color"
          media="(prefers-color-scheme: dark)"
          content={colors.dark.background}
        />
        <ScrollViewStyleReset />
        {/* The guide's own font file: no visit is told to a font service. */}
        <link
          rel="preload"
          href="/fonts/manrope-latin.woff2"
          as="font"
          type="font/woff2"
          crossOrigin="anonymous"
        />
        <style
          dangerouslySetInnerHTML={{
            __html:
              '@font-face{font-family:Manrope;src:url(/fonts/manrope-latin.woff2) format("woff2");font-weight:200 800;font-display:swap}',
          }}
        />
        {/* The wide layout is CSS, so the exported page has it before the
            code runs (issue #286). */}
        <style dangerouslySetInnerHTML={{ __html: layoutCss(colors) }} />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
