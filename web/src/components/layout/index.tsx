// src/components/layout/index.tsx
import { startTransition, useCallback, useState } from 'react';
import { Outlet, useNavigation } from 'react-router-dom';

import Footer from '../footer';
import Header from '../header';
import Aside from '@/components/aside';
import { SidebarProvider } from '@/components/ui/sidebar';
import { ClockProvider } from '@/providers/ClockProvider';
import { Flex, FlexCol } from '../flex';
import { cn } from '@/lib/utils';

const Layout = () => {
  const navigation = useNavigation();
  const isRouteLoading = navigation.state === 'loading';

  const [isOpen, setIsOpen] = useState(true);
  const toggleSidebar = useCallback(() => {
    startTransition(() => setIsOpen((v) => !v));
  }, []);

  // El reloj solo hace falta con sesión: vive acá y no envuelve la app entera.
  return (
    <ClockProvider>
      <SidebarProvider>
        <Flex className="h-dvh w-full overflow-hidden">
          <Aside isOpen={isOpen} />
          <FlexCol
            className={cn(
              'flex-1 relative transition-all duration-300 ease-in-out min-w-0 min-h-0',
              isOpen ? '' : 'ml-0'
            )}
          >
            <Header setIsOpen={toggleSidebar} />

            <main
              className="flex flex-1 w-full max-w-full mx-auto min-h-0 min-w-0 overflow-y-auto overflow-x-hidden px-3 py-1 sm:px-3 xl:px-4 2xl:px-5 2xl:py-2 justify-center"
              style={{
                scrollbarWidth: 'thin',
                scrollbarColor: '#666 transparent',
                // Reserva el lugar del scrollbar: si no, al aparecer angosta el contenido y
                // todo se reacomoda (CLS) cuando una lista pasa a tener scroll.
                scrollbarGutter: 'stable',
              }}
            >
              {isRouteLoading && (
                <div className="absolute inset-0 z-10 flex items-center justify-center">
                  <p>cargando</p>
                </div>
              )}

              <div className="w-full max-w-[1440px] flex flex-col flex-1 min-h-0">
                <Outlet />
              </div>
            </main>
            <Footer />
          </FlexCol>
        </Flex>
      </SidebarProvider>
    </ClockProvider>
  );
};

export default Layout;
