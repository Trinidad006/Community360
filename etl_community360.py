import json
import os
from datetime import datetime, timezone
import firebase_admin
from firebase_admin import credentials, firestore
import pandas as pd

CSV_USUARIOS = "comunidad_virtual_usuarios.csv"
CSV_INTERACCIONES = "comunidad_virtual_1000_interacciones.csv"
DIR_SALIDA = "datos_depurados"


def inicializar_firestore():
  cred_path = os.environ.get("GOOGLE_APPLICATION_CREDENTIALS")
  if not cred_path or not os.path.exists(cred_path):
    raise EnvironmentError(
        "No se encontro GOOGLE_APPLICATION_CREDENTIALS o el archivo no existe."
    )
  if not firebase_admin._apps:
    cred = credentials.Certificate(cred_path)
    firebase_admin.initialize_app(cred)
  return firestore.client()


def procesar_usuarios(ruta_csv: str):
  df = pd.read_csv(ruta_csv, encoding="utf-8-sig")
  recibidos = len(df)
  df.columns = [c.strip() for c in df.columns]

  df = df.drop_duplicates(subset=["id_usuario"], keep="first")
  df = df.drop_duplicates(subset=["alias"], keep="first")
  duplicados = recibidos - len(df)

  for col in df.select_dtypes(include="object").columns:
    df[col] = df[col].apply(
        lambda x: x.strip() if isinstance(x, str) and x.strip() != "" else None
    )

  usuarios_firestore = []
  usuarios_json = []
  consentimiento_map = {}
  sin_consentimiento = 0

  for _, row in df.iterrows():
    id_usuario = row["id_usuario"]
    f_ingreso = datetime.strptime(row["fecha_ingreso"], "%d/%m/%Y").replace(
        tzinfo=timezone.utc
    )
    u_actividad = datetime.strptime(
        row["ultima_actividad"], "%d/%m/%Y"
    ).replace(tzinfo=timezone.utc)
    if u_actividad < f_ingreso:
      u_actividad = f_ingreso

    consentimiento = str(row["consentimiento_datos"]).lower() == "si"
    es_artista = int(row["es_artista"]) == 1
    sentimiento_prom = float(row["sentimiento_promedio"])
    consentimiento_map[id_usuario] = consentimiento

    doc = {
        "alias": row["alias"],
        "fecha_ingreso": f_ingreso,
        "rango_edad": row["rango_edad"],
        "especie_fursona": row["especie_fursona"],
        "interes_principal": row["interes_principal"],
        "plataforma_principal": row["plataforma_principal"],
        "es_artista": es_artista,
        "ultima_actividad": u_actividad,
        "estatus": row["estatus"],
        "consentimiento_datos": consentimiento,
        "metricas": {
            "mensajes_30d": max(0, int(row["mensajes_30d"])),
            "reacciones_30d": max(0, int(row["reacciones_30d"])),
            "eventos_asistidos": max(0, int(row["eventos_asistidos"])),
            "comisiones_compradas": max(0, int(row["comisiones_compradas"])),
            "sentimiento_promedio": round(sentimiento_prom, 4),
        },
    }

    if consentimiento:
      ubicacion = {
          "pais": row["pais"],
          "estado": row["estado"],
          "ciudad": row["ciudad"],
          "zona_horaria": row["zona_horaria"],
      }
      if pd.notna(row["latitud"]) and pd.notna(row["longitud"]):
        ubicacion["coordenadas"] = {
            "lat": float(row["latitud"]),
            "lng": float(row["longitud"]),
        }
      doc["ubicacion"] = ubicacion
    else:
      sin_consentimiento += 1

    usuarios_firestore.append((id_usuario, doc))
    usuarios_json.append({
        "id_usuario": id_usuario,
        **doc,
        "fecha_ingreso": f_ingreso.isoformat(),
        "ultima_actividad": u_actividad.isoformat(),
    })

  stats = {
      "recibidos": recibidos,
      "aceptados": len(usuarios_firestore),
      "transformados": len(usuarios_firestore),
      "rechazados": duplicados,
      "duplicados": duplicados,
      "sin_consentimiento": sin_consentimiento,
  }
  return usuarios_firestore, usuarios_json, consentimiento_map, stats


def procesar_interacciones(
    ruta_csv: str, consentimiento_map: dict, id_ejecucion: str
):
  df = pd.read_csv(ruta_csv, encoding="utf-8-sig")
  recibidos = len(df)
  df.columns = [c.strip() for c in df.columns]

  df = df.drop_duplicates(subset=["id_interaccion"], keep="first")
  duplicados = recibidos - len(df)

  for col in df.select_dtypes(include="object").columns:
    df[col] = df[col].apply(
        lambda x: x.strip() if isinstance(x, str) and x.strip() != "" else None
    )

  validas_firestore = []
  validas_json = []
  cuarentena_firestore = []
  cuarentena_json = []

  resumen = {
      "total_interacciones": 0,
      "suma_sentimiento": 0.0,
      "por_canal": {},
      "por_tema": {},
      "por_tipo": {},
      "por_etiqueta": {},
  }
  sin_consentimiento_inter = 0

  for _, row in df.iterrows():
    id_interaccion = row["id_interaccion"]
    id_usuario = row["id_usuario"]

    ts_str = str(row["timestamp"]).replace("Z", "+00:00")
    fecha_hora = datetime.fromisoformat(ts_str).astimezone(timezone.utc)

    if pd.notna(row["etiquetas"]) and row["etiquetas"] is not None:
      etiquetas = [
          e.strip().lower()
          for e in str(row["etiquetas"]).split("|")
          if e.strip()
      ]
    else:
      etiquetas = []

    sentimiento = float(row["sentimiento"])
    longitud_texto = max(0, int(row["longitud_texto"]))
    reacciones_recibidas = max(0, int(row["reacciones_recibidas"]))

    if id_usuario not in consentimiento_map:
      registro_sin_geo = {
          "id_interaccion": id_interaccion,
          "id_usuario": id_usuario,
          "timestamp": fecha_hora.isoformat(),
          "canal": row["canal"],
          "tipo": row["tipo"],
          "tema": row["tema"],
          "sentimiento": round(sentimiento, 4),
          "idioma": row["idioma"],
          "dispositivo": row["dispositivo"],
          "longitud_texto": longitud_texto,
          "reacciones_recibidas": reacciones_recibidas,
          "etiquetas": etiquetas,
      }
      if row["tipo"] != "reaccion" and row["texto"] is not None:
        registro_sin_geo["texto"] = row["texto"]

      doc_cuarentena = {
          "id_interaccion": id_interaccion,
          "id_usuario_referido": id_usuario,
          "motivo": (
              "Referencia inexistente: id_usuario no existe en el padron"
          ),
          "id_ejecucion": id_ejecucion,
          "registro_original": registro_sin_geo,
          "fecha_registro": datetime.now(timezone.utc),
      }
      cuarentena_firestore.append((None, doc_cuarentena))
      cuarentena_json.append({
          **doc_cuarentena,
          "fecha_registro": doc_cuarentena["fecha_registro"].isoformat(),
      })
      continue

    doc_inter = {
        "id_usuario": id_usuario,
        "fecha_hora": fecha_hora,
        "canal": row["canal"],
        "tipo": row["tipo"],
        "tema": row["tema"],
        "sentimiento": round(sentimiento, 4),
        "idioma": row["idioma"],
        "dispositivo": row["dispositivo"],
        "longitud_texto": longitud_texto,
        "reacciones_recibidas": reacciones_recibidas,
        "etiquetas": etiquetas,
    }
    if row["tipo"] != "reaccion" and row["texto"] is not None:
      doc_inter["texto"] = row["texto"]

    if consentimiento_map[id_usuario]:
      if pd.notna(row["pais"]) and row["pais"] is not None:
        doc_inter["ubicacion"] = {
            "pais": row["pais"],
            "estado": row["estado"],
            "ciudad": row["ciudad"],
        }
    else:
      sin_consentimiento_inter += 1

    validas_firestore.append((id_interaccion, doc_inter))
    validas_json.append({
        "id_interaccion": id_interaccion,
        **doc_inter,
        "fecha_hora": fecha_hora.isoformat(),
    })

    resumen["total_interacciones"] += 1
    resumen["suma_sentimiento"] = round(
        resumen["suma_sentimiento"] + sentimiento, 4
    )
    resumen["por_canal"][row["canal"]] = (
        resumen["por_canal"].get(row["canal"], 0) + 1
    )
    resumen["por_tema"][row["tema"]] = resumen["por_tema"].get(row["tema"], 0) + 1
    resumen["por_tipo"][row["tipo"]] = resumen["por_tipo"].get(row["tipo"], 0) + 1
    for et in etiquetas:
      resumen["por_etiqueta"][et] = resumen["por_etiqueta"].get(et, 0) + 1

  resumen["actualizado_en"] = datetime.now(timezone.utc)
  stats = {
      "recibidos": recibidos,
      "aceptados": len(validas_firestore),
      "transformados": len(validas_firestore),
      "rechazados": len(cuarentena_firestore) + duplicados,
      "duplicados": duplicados,
      "huerfanos": len(cuarentena_firestore),
      "sin_consentimiento": sin_consentimiento_inter,
  }
  return (
      validas_firestore,
      validas_json,
      cuarentena_firestore,
      cuarentena_json,
      resumen,
      stats,
  )


def exportar_locales(usuarios_json, inter_json, cuarentena_json):
  os.makedirs(DIR_SALIDA, exist_ok=True)
  rutas = {
      "usuarios": os.path.join(DIR_SALIDA, "usuarios_limpios.json"),
      "interacciones": os.path.join(DIR_SALIDA, "interacciones_limpias.json"),
      "cuarentena": os.path.join(DIR_SALIDA, "cuarentena_interacciones.json"),
  }
  for key, ruta in rutas.items():
    data = (
        usuarios_json
        if key == "usuarios"
        else (inter_json if key == "interacciones" else cuarentena_json)
    )
    with open(ruta, "w", encoding="utf-8") as f:
      json.dump(data, f, ensure_ascii=False, indent=2)
  return rutas


def cargar_lotes_firestore(db, coleccion: str, registros: list, tam_lote: int = 400):
  batch = db.batch()
  contador = 0
  for doc_id, payload in registros:
    ref = (
        db.collection(coleccion).document(doc_id)
        if doc_id
        else db.collection(coleccion).document()
    )
    batch.set(ref, payload)
    contador += 1
    if contador % tam_lote == 0:
      batch.commit()
      batch = db.batch()
  if contador % tam_lote != 0:
    batch.commit()


def main():
  ahora = datetime.now(timezone.utc)
  id_ejecucion = f"ETL_{ahora.strftime('%Y%m%d_%H%M%S')}"
  print("=" * 65)
  print(f"INICIANDO PROCESO ETL COMMUNITY 360 | Ejecucion: {id_ejecucion}")
  print("=" * 65)

  u_fs, u_json, consent_map, stats_u = procesar_usuarios(CSV_USUARIOS)
  i_fs, i_json, c_fs, c_json, resumen_ind, stats_i = procesar_interacciones(
      CSV_INTERACCIONES, consent_map, id_ejecucion
  )

  print(
      f"[Usuarios]      Recibidos: {stats_u['recibidos']} | Aceptados:"
      f" {stats_u['aceptados']} | Duplicados: {stats_u['duplicados']} |"
      f" Anonimizados: {stats_u['sin_consentimiento']}"
  )
  print(
      f"[Interacciones] Recibidos: {stats_i['recibidos']} | Validados:"
      f" {stats_i['aceptados']} | Huerfanos: {stats_i['huerfanos']} | Sin"
      f" consentimiento: {stats_i['sin_consentimiento']}"
  )

  rutas = exportar_locales(u_json, i_json, c_json)
  print("\n[Local] Archivos depurados generados:")
  for nombre, ruta in rutas.items():
    print(f"  - {nombre}: {ruta}")

  print("\n[Nube] Conectando con Cloud Firestore...")
  db = inicializar_firestore()

  print("[Nube] Subiendo 'usuarios'...")
  cargar_lotes_firestore(db, "usuarios", u_fs)

  print("[Nube] Subiendo 'interacciones'...")
  cargar_lotes_firestore(db, "interacciones", i_fs)

  print("[Nube] Subiendo 'cuarentena'...")
  cargar_lotes_firestore(db, "cuarentena", c_fs)

  print("[Nube] Guardando 'indicadores/resumen'...")
  db.collection("indicadores").document("resumen").set(resumen_ind)

  print("[Nube] Registrando 'bitacora_etl'...")
  db.collection("bitacora_etl").document(f"{id_ejecucion}_usuarios").set({
      "fecha_ejecucion": ahora,
      "archivo_origen": CSV_USUARIOS,
      "registros_recibidos": stats_u["recibidos"],
      "registros_aceptados": stats_u["aceptados"],
      "registros_transformados": stats_u["transformados"],
      "registros_rechazados": stats_u["rechazados"],
  })
  db.collection("bitacora_etl").document(f"{id_ejecucion}_interacciones").set({
      "fecha_ejecucion": ahora,
      "archivo_origen": CSV_INTERACCIONES,
      "registros_recibidos": stats_i["recibidos"],
      "registros_aceptados": stats_i["aceptados"],
      "registros_transformados": stats_i["transformados"],
      "registros_rechazados": stats_i["rechazados"],
  })

  print("\n" + "=" * 65)
  print("PROCESO ETL FINALIZADO Y SINCRONIZADO CON CLOUD FIRESTORE")
  print("=" * 65)


if __name__ == "__main__":
  main()