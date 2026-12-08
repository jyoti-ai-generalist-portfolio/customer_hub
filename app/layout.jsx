import './globals.css';

import { IBM_Plex_Sans } from 'next/font/google';
const font = IBM_Plex_Sans({ subsets: ['latin'], weight: ['400', '600'], variable: '--font' });
export const metadata = { title: 'Customer Hub' };
export default function Root({ children }) {
  return (<html lang="en" className={font.variable}><body>{children}</body></html>);
}
