import './global.css';

export const metadata = {
  title: 'BTMS BOT',
  description: 'BTMS BOT is a chatbot that can answer questions about BTMS',
};

const RootLayout = ({ children }: { children: React.ReactNode }) => {
  return (
    <html lang="en" suppressHydrationWarning>
      <body suppressHydrationWarning>
        {children}
      </body>
    </html>
  );
};

export default RootLayout;