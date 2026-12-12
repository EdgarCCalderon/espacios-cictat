/**
 * Raíz HTML de Expo Router (sólo Web, Expo SDK 58).
 *
 * IMPORTANTE: en Expo SDK 58 es obligatorio usar `useServerDocumentContext()`
 * e inyectar `{headNodes}` (hoja de estilos de react-native-web, CSS y favicon)
 * y `{bodyNodes}` (fuentes de íconos y scripts del bundle cliente).
 */
import { ScrollViewStyleReset, useServerDocumentContext } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

export default function Root({ children }: PropsWithChildren) {
  const { bodyAttributes, bodyNodes, htmlAttributes, headNodes } = useServerDocumentContext();

  return (
    <html lang="es" {...htmlAttributes}>
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <title>Espacios CICTAT — DACyTI UJAT</title>
        <meta
          name="description"
          content="Sistema de reserva de salas y cubículos del CICTAT — DACyTI, Universidad Juárez Autónoma de Tabasco."
        />
        <meta name="theme-color" content="#FAF7F2" />

        {/* Evita que el body haga scroll por defecto: la app usa ScrollView propios. */}
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: 'body{background-color:#FAF7F2;}' }} />
        {headNodes}
      </head>
      <body {...bodyAttributes}>
        {children}
        {bodyNodes}
      </body>
    </html>
  );
}
