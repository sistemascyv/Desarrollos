# Instalador de un clic para Bot Tarifas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
>
> **Excepción de este plan:** las Tareas 1-3 compilan con PyInstaller usando el `venv` real ya instalado en `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\venv` (con PyInstaller 6.19.0 ya presente) y necesitan leer las credenciales reales de `BOT ACT TARIFAS\.env` para embeberlas en el instalador. Esto es específico de esta máquina Windows — un subagente en un entorno aislado sin este `venv` ni este archivo no puede ejecutarlas. Solo la Tarea 4 (cambios en el repo `Desarrollos`, sin dependencia de esta máquina puntual) es delegable de la forma estándar.

**Goal:** Reemplazar la instalación manual del conector `bottarifas://` (copiar carpeta + armar `venv` a mano) por un único `.exe` descargable desde Sistema CyV que instala todo solo, sin que la PC de destino necesite Python.

**Architecture:** `bot_runner.py` (que ya importa `bot_login.py`, sin tocar su lógica salvo un ajuste de rutas) se compila con PyInstaller en modo carpeta ("onedir"). Un segundo ejecutable (`instalador.exe`, PyInstaller modo "onefile") lleva esa carpeta compilada empaquetada adentro y, al correr, la copia a `%LOCALAPPDATA%\BotTarifas\`, escribe las credenciales, y registra el protocolo — todo con la librería estándar de Python, sin PowerShell.

**Tech Stack:** Python 3 + PyInstaller (ya instalado en el `venv` de `BOT ACT TARIFAS`), `winreg` (registro de Windows), React + TypeScript (Vite) para el botón de descarga.

## Global Constraints

- No se toca el flujo actual por `venv` de la PC de Sistemas — sigue funcionando exactamente igual que hoy.
- Las credenciales del instalador se embeben en el código fuente de `instalador.py` antes de compilar — nunca se piden ni se leen de un archivo externo en tiempo de ejecución.
- El registro de `bottarifas://` siempre usa la ruta absoluta ya resuelta (nunca el texto literal `%LOCALAPPDATA%`) — el registro de Windows no expande variables de entorno en un valor `REG_SZ` común.
- El ejecutable compilado de `bot_runner` es modo carpeta ("onedir"), no modo un-solo-archivo ("onefile") — un `.exe` de un solo archivo se autoextrae a una carpeta temporal en cada arranque, lo que rompería el anclaje de rutas de la Tarea 1 una vez instalado. El instalador en sí (`instalador.exe`) sí es "onefile" — es la única entrega descargable, corre una sola vez.
- Ninguna prueba de este plan toca la clave real `HKCU\Software\Classes\bottarifas` — las pruebas de registro usan un nombre de esquema descartable (ej. `bottarifasinstalltest`) y lo borran al terminar.
- Ninguna prueba de este plan dispara Selenium contra el sitio real de tarifas — todas las verificaciones se quedan en el paso anterior (faltan datos / no se pudo copiar / etc.), igual que las pruebas ya existentes de este mismo bot (`test_logs_ruta.py`, `test_bot_runner.py`).

---

## File Structure

- `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\bot_login.py` — ajuste de rutas para funcionar compilado (modificar)
- `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\test_frozen_paths.py` — prueba del ajuste de rutas (nuevo)
- `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\bot_runner.spec` — receta de compilación de `bot_runner` en modo carpeta (nuevo)
- `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\instalador.py` — el instalador (nuevo)
- `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\instalador.spec` — receta de compilación del instalador en modo un-solo-archivo (nuevo)
- `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\test_instalador.py` — prueba del instalador, sin tocar el registro real (nuevo)
- `C:\Users\SISTEMAS\Desarrollos\web\public\instalador_bot_tarifas.exe` — el ejecutable final compilado (nuevo, binario)
- `C:\Users\SISTEMAS\Desarrollos\web\src\pages\tarifas\BotTarifasPage.tsx` — botón de descarga (modificar)

---

## Task 1: Ajustar `bot_login.py` para funcionar compilado

**Files:**
- Modify: `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\bot_login.py:57-58`
- Create: `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\test_frozen_paths.py`

**Interfaces:**
- Produces: `bot_login.main(porcentaje_ajuste)` sigue teniendo la misma firma y el mismo comportamiento que hoy para el uso normal (no compilado) — el único cambio es que, cuando `sys.frozen` es `True` (compilado con PyInstaller), ancla `carpeta_bot` a `os.path.dirname(sys.executable)` en vez de `os.path.dirname(os.path.abspath(__file__))`.

- [ ] **Step 1: Ver el estado actual exacto de las líneas a cambiar**

Run: `sed -n '50,66p' "C:/Users/SISTEMAS/Desktop/BOT ACT TARIFAS/bot_login.py"`

Confirmá que coincide con esto antes de editar (si no coincide, el archivo cambió desde que se escribió este plan — pará y avisá):

```python
	try:
		porcentaje_float_check = float(str(porcentaje_ajuste).replace(",", ".").replace("%", ""))
	except ValueError:
		raise ValueError(f"Porcentaje inválido: '{porcentaje_ajuste}'")
	if not (0 < porcentaje_float_check <= 50):
		raise ValueError(f"Porcentaje fuera de rango razonable (0-50): {porcentaje_float_check}")

	load_dotenv()
	carpeta_bot = os.path.dirname(os.path.abspath(__file__))
	target_user = os.environ.get("BOT_TARIFAS_USER")
	target_pass = os.environ.get("BOT_TARIFAS_PASS")
	if not target_user or not target_pass:
```

- [ ] **Step 2: Aplicar el cambio**

Reemplazar exactamente estas dos líneas:

```python
	load_dotenv()
	carpeta_bot = os.path.dirname(os.path.abspath(__file__))
```

por:

```python
	# Compilado con PyInstaller (instalador de un clic): __file__ apunta a
	# una ruta sintética dentro del paquete, no a la ubicación real del
	# .exe -- hay que usar sys.executable en ese caso. Sin compilar (venv
	# de siempre), sigue exactamente igual que antes.
	if getattr(sys, "frozen", False):
		carpeta_bot = os.path.dirname(sys.executable)
	else:
		carpeta_bot = os.path.dirname(os.path.abspath(__file__))
	load_dotenv(os.path.join(carpeta_bot, ".env"))
```

(`sys` ya está importado en la línea `import time, os, sys` un poco más arriba en esta misma función — no hace falta agregar ningún import nuevo.)

- [ ] **Step 3: Escribir la prueba**

```python
# Verifica que bot_login.main() ancla la carpeta de logs (y la búsqueda
# del .env) al lugar correcto tanto sin compilar (usa __file__, como
# siempre) como compilado con PyInstaller (usa sys.executable, ya que
# __file__ no sirve ahí). Sigue el mismo patrón que test_logs_ruta.py:
# CWD apuntado a otro lado a propósito, para probar que igual no falla.
import os
import sys

import bot_login

ok_count = 0
fail_count = 0


def check(nombre, cond, extra=""):
    global ok_count, fail_count
    if cond:
        ok_count += 1
        print(f"  OK   {nombre}")
    else:
        fail_count += 1
        print(f"  FALLA {nombre} -> {extra}")


carpeta_bot = os.path.dirname(os.path.abspath(bot_login.__file__))
bot_login._ejecutar = lambda *a, **k: {"exito": True, "porcentaje_aplicado": 5.0, "sucursales": {}}

otro_dir = os.path.expanduser("~")
os.chdir(otro_dir)

# --- caso 1: sin compilar (comportamiento de siempre) ---
resultado = bot_login.main("5")
check("sin compilar: no revienta", resultado.get("exito") is True, resultado)
check("sin compilar: log en la carpeta real del bot", resultado["log_path"].startswith(carpeta_bot), resultado.get("log_path"))

# --- caso 2: simulando compilado con PyInstaller ---
carpeta_falsa = os.path.join(otro_dir, "carpeta_exe_de_mentira")
os.makedirs(carpeta_falsa, exist_ok=True)
sys.frozen = True
sys.executable = os.path.join(carpeta_falsa, "bot_runner.exe")
try:
    resultado2 = bot_login.main("5")
    check("compilado: no revienta", resultado2.get("exito") is True, resultado2)
    check("compilado: log en la carpeta del sys.executable simulado, NO en la carpeta real del script", resultado2["log_path"].startswith(carpeta_falsa), resultado2.get("log_path"))
    check("compilado: el log NO quedó en la carpeta real del bot", not resultado2["log_path"].startswith(carpeta_bot), resultado2.get("log_path"))
finally:
    del sys.frozen

print(f"\n{ok_count} ok, {fail_count} fallas")
raise SystemExit(1 if fail_count else 0)
```

- [ ] **Step 4: Correr la prueba**

Run: `cd "C:/Users/SISTEMAS/Desktop/BOT ACT TARIFAS" && ./venv/Scripts/python.exe test_frozen_paths.py`
Expected: `5 ok, 0 fallas` (o el número exacto de checks de arriba, todos OK), código de salida 0.

- [ ] **Step 5: Limpiar el archivo de log de prueba y confirmar que la carpeta `logs` real del bot no se ensució**

Run: `ls "C:/Users/SISTEMAS/Desktop/BOT ACT TARIFAS/logs/" | tail -3` (para confirmar que el log de esta prueba, si cayó ahí por el caso 1, es reciente y esperable — no hace falta borrarlo, es el mismo comportamiento que ya generan las pruebas existentes de este bot).

No hace falta commitear (esta carpeta no es un repo git) — el cambio queda guardado en el archivo tal cual.

---

## Task 2: Compilar `bot_runner` en modo carpeta

**Files:**
- Create: `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\bot_runner.spec`

**Interfaces:**
- Consumes: `bot_login.py` ajustado (Task 1).
- Produces: `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\dist\bot_runner\bot_runner.exe` (y sus archivos de soporte en esa misma carpeta) — un ejecutable que no necesita Python instalado en la PC donde corra.

- [ ] **Step 1: Escribir el `.spec`**

```python
# -*- mode: python ; coding: utf-8 -*-
# Modo "carpeta" (onedir), no "un solo archivo": bot_login.py ancla rutas
# a sys.executable cuando está compilado (ver Task 1), y eso solo tiene
# sentido si el .exe vive en una carpeta real y fija -- un .exe de un
# solo archivo se autoextrae a una carpeta temporal distinta cada vez.

a = Analysis(
    ['bot_runner.py'],
    pathex=[],
    binaries=[],
    datas=[],
    hiddenimports=['selenium.webdriver.chrome.webdriver'],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='bot_runner',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name='bot_runner',
)
```

- [ ] **Step 2: Compilar**

Run: `cd "C:/Users/SISTEMAS/Desktop/BOT ACT TARIFAS" && ./venv/Scripts/pyinstaller.exe bot_runner.spec`
Expected: termina sin errores, última línea algo como `INFO: Building COLLECT COLLECT-00.toc completed successfully.`

- [ ] **Step 3: Confirmar que el ejecutable existe y no necesita el `venv` para correr**

Run: `ls "C:/Users/SISTEMAS/Desktop/BOT ACT TARIFAS/dist/bot_runner/bot_runner.exe"`
Expected: el archivo existe.

- [ ] **Step 4: Probar que corre standalone y escribe el error esperado (sin tocar Selenium ni el sitio real)**

Llamarlo SIN argumentos (el mismo camino que ya prueba `test_bot_runner.py` para el caso "faltan datos", ahora contra el `.exe` compilado en vez del script):

```bash
rm -f "C:/Users/SISTEMAS/Desktop/BOT ACT TARIFAS/dist/bot_runner/logs/bot_runner_errores.log"
"C:/Users/SISTEMAS/Desktop/BOT ACT TARIFAS/dist/bot_runner/bot_runner.exe"
sleep 1
cat "C:/Users/SISTEMAS/Desktop/BOT ACT TARIFAS/dist/bot_runner/logs/bot_runner_errores.log"
```

Expected: el archivo de log existe **dentro de `dist/bot_runner/logs/`** (al lado del `.exe`, no en ninguna carpeta temporal ni en la carpeta original del script) y contiene una línea con `Falta el argumento del protocolo`. Esto confirma dos cosas a la vez: que el `.exe` corre solo sin el `venv`, y que el ajuste de rutas de la Task 1 funciona igual de bien compilado.

No hace falta commitear (no es un repo git).

---

## Task 3: Escribir y compilar el instalador

**Files:**
- Create: `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\instalador.py`
- Create: `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\instalador.spec`
- Create: `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\test_instalador.py`

**Interfaces:**
- Consumes: `dist/bot_runner/` (Task 2).
- Produces: funciones testeables `copiar_bot(origen, destino)`, `escribir_env(destino, usuario, clave)`, `registrar_protocolo(ruta_exe, nombre_esquema)` — y un `main()` que las llama con los valores reales de producción. Compilado: `C:\Users\SISTEMAS\Desktop\BOT ACT TARIFAS\dist\instalador\instalador.exe`.

- [ ] **Step 1: Leer las credenciales reales para embeberlas**

Run: `cat "C:/Users/SISTEMAS/Desktop/BOT ACT TARIFAS/.env"`

Vas a ver algo como:
```
BOT_TARIFAS_USER=<usuario real>
BOT_TARIFAS_PASS=<contraseña real>
```

Usá esos valores reales (no los inventes ni los dejes en blanco) en el Step 2 de abajo, en `CREDENCIALES_USUARIO` / `CREDENCIALES_CLAVE`.

- [ ] **Step 2: Escribir `instalador.py`**

```python
"""Instalador de un clic para el conector bottarifas:// -- copia el bot
ya compilado (sin necesitar Python en la PC de destino), escribe las
credenciales, y registra el protocolo. Ver
docs/superpowers/specs/2026-09-25-instalador-bot-tarifas-design.md en el
repo Desarrollos.
"""
import ctypes
import os
import shutil
import sys
import winreg

# Credenciales reales del sitio de tarifas -- vienen embebidas acá a
# propósito (confirmado con el usuario), no se piden ni se leen de
# ningún otro lado en tiempo de instalación.
CREDENCIALES_USUARIO = "PEGAR_AQUI_EL_USUARIO_REAL"
CREDENCIALES_CLAVE = "PEGAR_AQUI_LA_CLAVE_REAL"


def copiar_bot(origen: str, destino: str) -> str:
    """Copia la carpeta compilada de bot_runner a destino. Devuelve la
    ruta del .exe ya instalado."""
    if os.path.isdir(destino):
        shutil.rmtree(destino)
    shutil.copytree(origen, destino)
    return os.path.join(destino, "bot_runner.exe")


def escribir_env(destino: str, usuario: str, clave: str) -> None:
    with open(os.path.join(destino, ".env"), "w", encoding="utf-8") as f:
        f.write(f"BOT_TARIFAS_USER={usuario}\n")
        f.write(f"BOT_TARIFAS_PASS={clave}\n")


def registrar_protocolo(ruta_exe: str, nombre_esquema: str = "bottarifas") -> None:
    comando = f'"{ruta_exe}" "%1"'
    clave_esquema = winreg.CreateKey(winreg.HKEY_CURRENT_USER, f"Software\\Classes\\{nombre_esquema}")
    winreg.SetValueEx(clave_esquema, "", 0, winreg.REG_SZ, f"URL:{nombre_esquema} Protocol")
    winreg.SetValueEx(clave_esquema, "URL Protocol", 0, winreg.REG_SZ, "")
    winreg.CloseKey(clave_esquema)
    clave_comando = winreg.CreateKey(winreg.HKEY_CURRENT_USER, f"Software\\Classes\\{nombre_esquema}\\shell\\open\\command")
    winreg.SetValueEx(clave_comando, "", 0, winreg.REG_SZ, comando)
    winreg.CloseKey(clave_comando)


def main():
    try:
        if getattr(sys, "frozen", False):
            carpeta_bundle = os.path.join(sys._MEIPASS, "bot_runner")
        else:
            carpeta_bundle = os.path.join(os.path.dirname(os.path.abspath(__file__)), "dist", "bot_runner")

        destino = os.path.join(os.environ["LOCALAPPDATA"], "BotTarifas", "bot_runner")
        ruta_exe = copiar_bot(carpeta_bundle, destino)
        # bot_login.py (Task 1) busca el .env en os.path.dirname(sys.executable),
        # o sea al lado de bot_runner.exe -- misma carpeta "destino", no un
        # nivel arriba.
        escribir_env(destino, CREDENCIALES_USUARIO, CREDENCIALES_CLAVE)
        registrar_protocolo(ruta_exe)
        ctypes.windll.user32.MessageBoxW(
            0,
            "Instalación completa. Ya podés usar \"Actualizar Tarifas\" desde Sistema CyV en esta PC.",
            "Bot Tarifas",
            0x40,  # MB_ICONINFORMATION
        )
    except Exception as e:
        ctypes.windll.user32.MessageBoxW(
            0,
            f"No se pudo instalar: {e}",
            "Bot Tarifas — Error",
            0x10,  # MB_ICONERROR
        )
        raise


if __name__ == "__main__":
    main()
```

Reemplazá `PEGAR_AQUI_EL_USUARIO_REAL` / `PEGAR_AQUI_LA_CLAVE_REAL` por los valores reales del Step 1.

**Nota sobre la ruta del `.env`:** `escribir_env` recibe `os.path.dirname(destino)` (es decir, `%LOCALAPPDATA%\BotTarifas\`, la carpeta que CONTIENE a `bot_runner\`) — porque `bot_login.py` (Task 1) busca el `.env` en `os.path.dirname(sys.executable)`, y `sys.executable` para el `.exe` instalado es `%LOCALAPPDATA%\BotTarifas\bot_runner\bot_runner.exe` — su carpeta es `...\BotTarifas\bot_runner\`, no `...\BotTarifas\`. **Esto es una contradicción con el código de arriba tal como está escrito** (`escribir_env` recibe `os.path.dirname(destino)` = `...\BotTarifas\`, pero `bot_login.py` va a buscar el `.env` en `...\BotTarifas\bot_runner\`, un nivel más adentro). Corregilo antes de seguir: la línea correcta es

```python
        escribir_env(destino, CREDENCIALES_USUARIO, CREDENCIALES_CLAVE)
```

(sin el `os.path.dirname(...)` de más), para que el `.env` quede en la MISMA carpeta que `bot_runner.exe`, no un nivel arriba. Sacá también el comentario que quedó mal puesto junto a esa línea.

- [ ] **Step 3: Escribir `instalador.spec`**

```python
# -*- mode: python ; coding: utf-8 -*-
# Modo "un solo archivo" (onefile): es la única entrega descargable, se
# corre una sola vez -- la demora de autoextracción no importa acá (a
# diferencia de bot_runner, que se relanza en cada actualización de
# tarifas).

a = Analysis(
    ['instalador.py'],
    pathex=[],
    binaries=[],
    datas=[('dist/bot_runner', 'bot_runner')],
    hiddenimports=[],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='instalador_bot_tarifas',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
```

- [ ] **Step 4: Escribir la prueba, SIN tocar el registro real ni instalar en la ubicación real**

```python
# Prueba las 3 funciones del instalador contra una carpeta y una clave
# de registro descartables -- nunca toca %LOCALAPPDATA%\BotTarifas\ real
# ni la clave real HKCU\Software\Classes\bottarifas.
import os
import shutil
import tempfile
import winreg

import instalador

ok_count = 0
fail_count = 0


def check(nombre, cond, extra=""):
    global ok_count, fail_count
    if cond:
        ok_count += 1
        print(f"  OK   {nombre}")
    else:
        fail_count += 1
        print(f"  FALLA {nombre} -> {extra}")


carpeta_prueba = tempfile.mkdtemp(prefix="prueba_instalador_")
origen = os.path.join(carpeta_prueba, "origen_bot_runner")
os.makedirs(origen)
with open(os.path.join(origen, "bot_runner.exe"), "w") as f:
    f.write("contenido de mentira, no es un .exe real")

destino = os.path.join(carpeta_prueba, "BotTarifas", "bot_runner")
ruta_exe = instalador.copiar_bot(origen, destino)
check("copiar_bot: devuelve la ruta esperada del .exe", ruta_exe == os.path.join(destino, "bot_runner.exe"), ruta_exe)
check("copiar_bot: el .exe quedó copiado de verdad", os.path.isfile(ruta_exe))

instalador.escribir_env(destino, "usuario_de_prueba", "clave_de_prueba")
ruta_env = os.path.join(destino, ".env")
check("escribir_env: el .env quedó al lado del .exe", os.path.isfile(ruta_env))
contenido_env = open(ruta_env, encoding="utf-8").read()
check("escribir_env: tiene el usuario", "usuario_de_prueba" in contenido_env, contenido_env)
check("escribir_env: tiene la clave", "clave_de_prueba" in contenido_env, contenido_env)

ESQUEMA_PRUEBA = "bottarifasinstalltest"
try:
    instalador.registrar_protocolo(ruta_exe, nombre_esquema=ESQUEMA_PRUEBA)
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, f"Software\\Classes\\{ESQUEMA_PRUEBA}\\shell\\open\\command") as k:
        valor, _ = winreg.QueryValueEx(k, "")
    check("registrar_protocolo: el comando registrado apunta al .exe copiado", ruta_exe in valor, valor)
finally:
    # Limpieza: borrar la clave de prueba, nunca tocar "bottarifas" real.
    try:
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, f"Software\\Classes\\{ESQUEMA_PRUEBA}\\shell\\open\\command")
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, f"Software\\Classes\\{ESQUEMA_PRUEBA}\\shell\\open")
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, f"Software\\Classes\\{ESQUEMA_PRUEBA}\\shell")
        winreg.DeleteKey(winreg.HKEY_CURRENT_USER, f"Software\\Classes\\{ESQUEMA_PRUEBA}")
    except FileNotFoundError:
        pass

# Confirmar que la clave real de producción, si existe, sigue apuntando
# a donde tiene que apuntar (no se tocó por accidente).
try:
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Software\\Classes\\bottarifas\\shell\\open\\command") as k:
        valor_real, _ = winreg.QueryValueEx(k, "")
    check("la clave real 'bottarifas' sigue existiendo y sin tocar", "bot_runner.py" in valor_real or "bot_runner.exe" in valor_real, valor_real)
except FileNotFoundError:
    print("  (la clave real 'bottarifas' no existe en este momento -- no es parte de esta prueba)")

shutil.rmtree(carpeta_prueba, ignore_errors=True)

print(f"\n{ok_count} ok, {fail_count} fallas")
raise SystemExit(1 if fail_count else 0)
```

- [ ] **Step 5: Correr la prueba**

Run: `cd "C:/Users/SISTEMAS/Desktop/BOT ACT TARIFAS" && ./venv/Scripts/python.exe test_instalador.py`
Expected: todos los checks OK, código de salida 0. Si el check de "la clave real 'bottarifas' sigue existiendo y sin tocar" falla, PARAR inmediatamente y revisar — significaría que algo tocó el registro real de producción.

- [ ] **Step 6: Compilar el instalador**

Run: `cd "C:/Users/SISTEMAS/Desktop/BOT ACT TARIFAS" && ./venv/Scripts/pyinstaller.exe instalador.spec`
Expected: termina sin errores. Resultado en `dist/instalador_bot_tarifas.exe` (un solo archivo).

No hace falta commitear (no es un repo git).

---

## Task 4: Botón de descarga en Sistema CyV

**Files:**
- Create: `C:\Users\SISTEMAS\Desarrollos\web\public\instalador_bot_tarifas.exe` (copiado desde Task 3, binario)
- Modify: `C:\Users\SISTEMAS\Desarrollos\web\src\pages\tarifas\BotTarifasPage.tsx`

**Interfaces:**
- Consumes: `dist/instalador_bot_tarifas.exe` (Task 3).
- Produces: el archivo servido en `https://<dominio>/instalador_bot_tarifas.exe` (mismo mecanismo que `favicon.ico` — `web/public/` se copia a `web/dist/` en cada build, y `web/dist/` se sincroniza a `pb_public/` sin `--delete`).

- [ ] **Step 1: Copiar el ejecutable compilado al repo**

```bash
cp "C:/Users/SISTEMAS/Desktop/BOT ACT TARIFAS/dist/instalador_bot_tarifas.exe" "C:/Users/SISTEMAS/Desarrollos/web/public/instalador_bot_tarifas.exe"
```

- [ ] **Step 2: Agregar el botón**

En `web/src/pages/tarifas/BotTarifasPage.tsx`, buscá el bloque del formulario principal (el que tiene el input de porcentaje y el botón "Actualizar tarifas") y agregá, justo antes, una línea con el link de descarga:

```tsx
        <div className="hint" style={{ marginBottom: 10 }}>
          ¿Primera vez en esta PC?{' '}
          <a className="link" href="/instalador_bot_tarifas.exe" download>
            Descargar instalador
          </a>
          {' '}— se instala solo, sin pedir nada, con un doble clic.
        </div>
```

Colocalo dentro del mismo `<div className="card">` que ya tiene el formulario, antes del `<div className="row">` que contiene el input y el botón "Actualizar tarifas" — leé el archivo actual primero para ubicar el punto exacto de inserción (el diseño exacto puede haber cambiado un poco desde que se escribió este plan).

- [ ] **Step 3: Build**

Run: `cd "C:/Users/SISTEMAS/Desarrollos/web" && npm run build`
Expected: build exitoso, sin errores de TypeScript. Confirmá además que el `.exe` quedó copiado:

Run: `ls "C:/Users/SISTEMAS/Desarrollos/web/dist/instalador_bot_tarifas.exe"`
Expected: el archivo existe en `dist/`.

- [ ] **Step 4: Commit**

```bash
cd "C:/Users/SISTEMAS/Desarrollos"
git add web/public/instalador_bot_tarifas.exe web/src/pages/tarifas/BotTarifasPage.tsx
git commit -m "Bot Tarifas: botón de descarga del instalador de un clic"
```

- [ ] **Step 5: Push y verificar el deploy**

```bash
git push origin claude/cyv-driver-renditions-form-h4l5fu
```

Sondear `https://api.github.com/repos/sistemascyv/Desarrollos/actions/runs?branch=claude/cyv-driver-renditions-form-h4l5fu&per_page=1` hasta que `status` sea `completed`, y confirmar `conclusion: success` — mismo patrón ya usado en todo este proyecto.

- [ ] **Step 6: Prueba real, en otra PC si es posible**

En Sistema CyV, entrar a Actualizar Tarifas, hacer clic en "Descargar instalador", y correr el `.exe` descargado en una PC que **no** sea la de Sistemas (idealmente la misma PC con Windows 8.1 que falló) — confirmar que el cartel de "Instalación completa" aparece, y que después el botón "Actualizar tarifas" abre correctamente. Si no hay otra PC disponible en el momento, al menos confirmar que la descarga funciona y que el `.exe` no está corrupto (se puede abrir).
