import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { pb } from './pb';
import { esErrorDeRed } from './offlineQueue';
import type { Usuario, Rol } from '../types';

interface AuthContextValue {
  usuario: Usuario | null;
  isAuthed: boolean;
  isAdmin: boolean;
  login: (identity: string, password: string) => Promise<void>;
  logout: () => void;
  canAccessModule: (moduleId: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function recordToUsuario(): Usuario | null {
  const model = pb.authStore.record;
  if (!model) return null;
  return {
    id: model.id,
    created: model.created,
    updated: model.updated,
    username: model.username,
    email: model.email,
    nombre: model.nombre,
    rol: model.rol as Rol,
    activo: model.activo,
    modulos: model.modulos || [],
    sucursal: model.sucursal,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [usuario, setUsuario] = useState<Usuario | null>(recordToUsuario());

  useEffect(() => {
    return pb.authStore.onChange(() => {
      setUsuario(recordToUsuario());
    });
  }, []);

  useEffect(() => {
    if (!pb.authStore.token) return; // nunca se logueó en esta PC -- nada que limpiar ni refrescar
    if (!pb.authStore.isValid) {
      // Token vencido: antes esto cortaba acá sin limpiar nada, dejando
      // "usuario" cacheado como si siguiera logueado -- isAuthed quedaba
      // true para siempre con un token muerto, y cada pedido a PocketBase
      // volvía 200 OK con 0 resultados (la regla de acceso lo trata como
      // no autenticado) en vez de mandar al login.
      pb.authStore.clear();
      return;
    }
    // Los datos del usuario (rol, módulos) quedan cacheados en el navegador
    // desde el login -- se piden frescos al abrir la app Y cada 5 minutos
    // mientras la pestaña sigue abierta, para que los cambios de un admin
    // (agregar/quitar módulos, rol, desactivar) se reflejen sin esperar a
    // que el usuario cierre sesión por su cuenta. authRefresh ya rechaza
    // (pb_hooks/usuarios.pb.js) si "activo" pasó a false entretanto.
    function refrescar() {
      pb.collection('usuarios')
        .authRefresh()
        .then(() => refetchFullRecord())
        .catch((e) => {
          // Sin conexión (choferes/operadores en ruta, zonas sin señal) esto
          // también falla -- con error de red no hay que desloguear a nadie
          // que todavía tiene un token local válido, solo seguir con lo que
          // ya había en caché, igual que ya hace refetchFullRecord().
          if (!esErrorDeRed(e)) pb.authStore.clear();
        });
    }
    refrescar();
    const intervalo = setInterval(refrescar, 5 * 60 * 1000);
    return () => clearInterval(intervalo);
  }, []);

  // auth-refresh y auth-with-password no devuelven los campos tipo "json"
  // (como modulos) en el registro que traen — hay que pedirlo aparte con
  // una consulta normal y fusionarlo al registro cacheado en el authStore.
  async function refetchFullRecord() {
    const id = pb.authStore.record?.id;
    if (!id) return;
    try {
      const full = await pb.collection('usuarios').getOne(id);
      pb.authStore.save(pb.authStore.token, full);
    } catch {
      /* sin conexión: seguimos con lo que había en caché */
    }
  }

  async function login(identity: string, password: string) {
    const result = await pb.collection('usuarios').authWithPassword(identity, password);
    if (result.record.activo === false) {
      pb.authStore.clear();
      throw new Error('Usuario desactivado. Contactá a un administrador.');
    }
    await refetchFullRecord();
  }

  function logout() {
    pb.authStore.clear();
  }

  const isAdmin = usuario?.rol === 'admin';

  function canAccessModule(moduleId: string) {
    if (isAdmin) return true;
    return !!usuario?.modulos?.includes(moduleId);
  }

  const value: AuthContextValue = {
    usuario,
    isAuthed: !!usuario,
    isAdmin,
    login,
    logout,
    canAccessModule,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth debe usarse dentro de <AuthProvider>');
  return ctx;
}
