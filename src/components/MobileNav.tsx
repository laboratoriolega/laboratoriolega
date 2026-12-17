"use client";

import { useState } from "react";
import { Menu, X, LogOut } from "lucide-react";
import SidebarNav from "./SidebarNav";
import ThemeToggle from "./ThemeToggle";
import { logoutAction } from "@/actions/auth";

export default function MobileNav({ session, userData }: { session: any, userData?: any }) {
  const [isOpen, setIsOpen] = useState(false);

  const userDisplayName = userData?.full_name || session?.username || 'Usuario';
  const userRole = userData?.role || session?.role || 'staff';
  const avatarUrl = userData?.avatar_url;
  const updatedTime = userData?.updated_at ? new Date(userData.updated_at).getTime() : Date.now();

  return (
    <>
      <div className="show-mobile" style={{ 
        position: 'fixed', 
        top: 0, 
        left: 0, 
        right: 0, 
        zIndex: 100,
        background: 'var(--glass-bg)',
        backdropFilter: 'blur(10px)',
        padding: '0.75rem 1rem',
        borderBottom: '1px solid var(--glass-border)',
        justifyContent: 'space-between',
        alignItems: 'center'
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <img src="/logoNavidad.png" alt="LEGA" className="logo-light" style={{ height: '32px', objectFit: 'contain' }} />
          <img src="/logoBNavidad.png" alt="LEGA" className="logo-dark" style={{ height: '32px', objectFit: 'contain' }} />
        </div>
        <button className="show-mobile" onClick={() => setIsOpen(true)} style={{ color: 'var(--text-main)', padding: '0.5rem' }}>
          <Menu size={24} />
        </button>
      </div>

      {/* Drawer Overlay */}
      {isOpen && (
        <div 
          onClick={() => setIsOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.5)',
            zIndex: 101,
            backdropFilter: 'blur(4px)'
          }}
        />
      )}

      {/* Drawer */}
      <div style={{
        position: 'fixed',
        top: 0,
        left: isOpen ? 0 : '-100%',
        bottom: 0,
        width: '80%',
        maxWidth: '300px',
        background: 'var(--bg-gradient-start)',
        zIndex: 102,
        transition: 'left 0.3s ease',
        display: 'flex',
        flexDirection: 'column',
        padding: '1.5rem',
        boxShadow: '4px 0 20px rgba(0,0,0,0.1)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
             <img src="/logoNavidad.png" alt="LEGA" className="logo-light" style={{ height: '28px', objectFit: 'contain' }} />
             <img src="/logoBNavidad.png" alt="LEGA" className="logo-dark" style={{ height: '28px', objectFit: 'contain' }} />
          </div>
          <button onClick={() => setIsOpen(false)} style={{ color: 'var(--text-main)' }}>
            <X size={24} />
          </button>
        </div>

        <ThemeToggle />
        <div style={{ flex: 1, overflowY: 'auto', marginTop: '1rem' }} onClick={() => setIsOpen(false)}>
           <SidebarNav session={session} />
        </div>

        <div style={{ marginTop: 'auto', paddingTop: '1.5rem', borderTop: '1px solid var(--glass-border)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1rem' }}>
            <div style={{ 
              width: '36px', height: '36px', background: 'var(--primary)', borderRadius: '50%', 
              color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center', 
              fontWeight: 'bold', fontSize: '0.85rem', overflow: 'hidden', border: '2px solid var(--glass-border)'
            }}>
              {avatarUrl ? (
                <img src={`/api/avatar/${userData.id}?v=${updatedTime}`} alt="Avatar" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                userDisplayName.charAt(0).toUpperCase()
              )}
            </div>
            <div>
              <p style={{ fontWeight: 600, fontSize: '0.85rem', color: 'var(--text-main)', margin: 0 }}>{userDisplayName}</p>
              <p style={{ fontSize: '0.7rem', color: 'var(--text-muted)', margin: 0, textTransform: 'capitalize' }}>{userRole}</p>
            </div>
          </div>
          <form action={logoutAction}>
            <button type="submit" style={{ 
              width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem', 
              padding: '0.65rem', background: 'rgba(239, 68, 68, 0.1)', color: 'var(--danger)', 
              borderRadius: '8px', fontWeight: 600, fontSize: '0.8rem', border: 'none'
            }}>
              <LogOut size={16} /> Cerrar Sesión
            </button>
          </form>
        </div>
      </div>
      
    </>
  );
}
