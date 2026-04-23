import './global.css';

export const metadata = {
  title: 'F1GPT',
  description: 'F1GPT is a chatbot that can answer questions about Formula 1',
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