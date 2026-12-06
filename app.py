import json
import os
import re
import sqlite3
from datetime import datetime
from functools import wraps

from flask import Flask, g, jsonify, request, send_from_directory, session

HORARIO_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")

# Horários que aparecem por padrão em qualquer dia disponível que a Paola ainda
# não configurou manualmente. Ela pode trocar por dia; isso é só o ponto de partida.
DEFAULT_HORARIOS = ["10:00", "14:00", "16:00"]

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
# Em produção (Render), aponte DB_PATH para um disco persistente, ex.
# /var/data/paola.db — sem isso o banco fica na pasta do app, que é apagada
# a cada deploy/reinício do serviço.
DB_PATH = os.environ.get("DB_PATH") or os.path.join(BASE_DIR, "paola.db")

# Troque essa senha antes de publicar o site pra Paola de verdade.
# Pode sobrescrever definindo a variável de ambiente ADMIN_PASSWORD.
ADMIN_PASSWORD = os.environ.get("ADMIN_PASSWORD", "paola2026")

app = Flask(__name__, static_folder=None)
app.secret_key = os.environ.get("SECRET_KEY", "troque-esta-chave-antes-de-publicar")

DIA_STATUS = {"disponivel", "ocupado", "bloqueado"}
PEDIDO_STATUS = {"pendente", "confirmado", "concluido", "cancelado"}


def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DB_PATH)
        g.db.row_factory = sqlite3.Row
    return g.db


@app.teardown_appcontext
def close_db(_exc):
    db = g.pop("db", None)
    if db is not None:
        db.close()


def init_db():
    db = sqlite3.connect(DB_PATH)
    db.row_factory = sqlite3.Row
    db.execute(
        """
        CREATE TABLE IF NOT EXISTS dias (
            data TEXT PRIMARY KEY,
            status TEXT NOT NULL,
            nota TEXT DEFAULT '',
            horarios TEXT DEFAULT '[]'
        )
        """
    )
    colunas = {row["name"] for row in db.execute("PRAGMA table_info(dias)")}
    if "horarios" not in colunas:
        db.execute("ALTER TABLE dias ADD COLUMN horarios TEXT DEFAULT '[]'")

    db.execute(
        """
        CREATE TABLE IF NOT EXISTS pedidos (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            cliente_nome TEXT NOT NULL,
            cliente_whatsapp TEXT DEFAULT '',
            servico TEXT DEFAULT '',
            data TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pendente',
            observacoes TEXT DEFAULT '',
            criado_em TEXT NOT NULL
        )
        """
    )
    db.commit()
    db.close()


def login_required(view):
    @wraps(view)
    def wrapped(*args, **kwargs):
        if not session.get("is_admin"):
            return jsonify({"erro": "não autenticado"}), 401
        return view(*args, **kwargs)

    return wrapped


# ---------------------------------------------------------------------------
# Páginas estáticas
# ---------------------------------------------------------------------------
# Lista explícita do que pode ser servido — evita expor app.py, paola.db,
# requirements.txt etc. por acidente (static_folder=None desliga a rota
# automática do Flask que serviria a pasta inteira).
PAGINAS_PUBLICAS = {
    "index.html",
    "servicos.html",
    "portfolio.html",
    "contato.html",
    "agenda.html",
    "admin.html",
}


@app.route("/")
def home():
    return send_from_directory(BASE_DIR, "index.html")


@app.get("/<string:pagina>")
def paginas_publicas(pagina):
    if pagina not in PAGINAS_PUBLICAS:
        return jsonify({"erro": "não encontrado"}), 404
    return send_from_directory(BASE_DIR, pagina)


@app.get("/css/<path:filename>")
def arquivos_css(filename):
    return send_from_directory(os.path.join(BASE_DIR, "css"), filename)


@app.get("/js/<path:filename>")
def arquivos_js(filename):
    return send_from_directory(os.path.join(BASE_DIR, "js"), filename)


@app.get("/assets/<path:filename>")
def arquivos_assets(filename):
    return send_from_directory(os.path.join(BASE_DIR, "assets"), filename)


# ---------------------------------------------------------------------------
# Auth
# ---------------------------------------------------------------------------
@app.post("/api/admin/login")
def admin_login():
    data = request.get_json(silent=True) or {}
    senha = data.get("senha", "")
    if senha and senha == ADMIN_PASSWORD:
        session["is_admin"] = True
        session.permanent = True
        return jsonify({"ok": True})
    return jsonify({"ok": False, "erro": "senha incorreta"}), 401


@app.post("/api/admin/logout")
def admin_logout():
    session.clear()
    return jsonify({"ok": True})


@app.get("/api/admin/session")
def admin_session():
    return jsonify({"autenticado": bool(session.get("is_admin"))})


# ---------------------------------------------------------------------------
# Dias (agenda) — leitura pública, escrita só admin
# ---------------------------------------------------------------------------
def _parse_horarios(raw):
    try:
        valores = json.loads(raw) if raw else []
    except (TypeError, ValueError):
        return []
    return valores if isinstance(valores, list) else []


def _validar_horarios(valores):
    if not isinstance(valores, list):
        return None
    limpos = []
    for h in valores:
        if not isinstance(h, str) or not HORARIO_RE.match(h):
            return None
        if h not in limpos:
            limpos.append(h)
    return sorted(limpos)


def _dias_do_mes(mes, incluir_nota):
    db = get_db()
    rows = db.execute(
        "SELECT data, status, nota, horarios FROM dias WHERE data LIKE ? ORDER BY data",
        (f"{mes}-%",),
    ).fetchall()
    resultado = {}
    for row in rows:
        horarios = _parse_horarios(row["horarios"])
        if incluir_nota:
            resultado[row["data"]] = {"status": row["status"], "nota": row["nota"], "horarios": horarios}
        else:
            resultado[row["data"]] = row["status"]
    return resultado


@app.get("/api/dias")
def dias_publico():
    mes = request.args.get("mes", "")
    if len(mes) != 7:
        return jsonify({"erro": "parâmetro mes inválido, use YYYY-MM"}), 400
    return jsonify(_dias_do_mes(mes, incluir_nota=False))


def _dia_efetivo(data_str, incluir_nota):
    """Estado 'de verdade' de um dia: usa o que está salvo, ou cai no horário
    padrão (só quando disponível) se a Paola nunca mexeu nesse dia."""
    db = get_db()
    row = db.execute(
        "SELECT status, nota, horarios FROM dias WHERE data = ?", (data_str,)
    ).fetchone()
    if row is None:
        resultado = {"status": "disponivel", "horarios": list(DEFAULT_HORARIOS), "usando_padrao": True}
        if incluir_nota:
            resultado["nota"] = ""
        return resultado
    resultado = {
        "status": row["status"],
        "horarios": _parse_horarios(row["horarios"]),
        "usando_padrao": False,
    }
    if incluir_nota:
        resultado["nota"] = row["nota"]
    return resultado


@app.get("/api/dias/<data_str>")
def dia_publico_detalhe(data_str):
    try:
        datetime.strptime(data_str, "%Y-%m-%d")
    except ValueError:
        return jsonify({"erro": "data inválida, use YYYY-MM-DD"}), 400
    return jsonify(_dia_efetivo(data_str, incluir_nota=False))


@app.get("/api/admin/dias")
@login_required
def dias_admin():
    mes = request.args.get("mes", "")
    if len(mes) != 7:
        return jsonify({"erro": "parâmetro mes inválido, use YYYY-MM"}), 400
    return jsonify(_dias_do_mes(mes, incluir_nota=True))


@app.get("/api/admin/dias/<data_str>")
@login_required
def dia_admin_detalhe(data_str):
    try:
        datetime.strptime(data_str, "%Y-%m-%d")
    except ValueError:
        return jsonify({"erro": "data inválida, use YYYY-MM-DD"}), 400
    return jsonify(_dia_efetivo(data_str, incluir_nota=True))


@app.put("/api/admin/dias/<data_str>")
@login_required
def dia_upsert(data_str):
    body = request.get_json(silent=True) or {}
    status = body.get("status")
    nota = body.get("nota", "")
    horarios = _validar_horarios(body.get("horarios", []))
    if status not in DIA_STATUS:
        return jsonify({"erro": "status inválido"}), 400
    if horarios is None:
        return jsonify({"erro": "horários inválidos, use o formato HH:MM"}), 400
    try:
        datetime.strptime(data_str, "%Y-%m-%d")
    except ValueError:
        return jsonify({"erro": "data inválida, use YYYY-MM-DD"}), 400

    db = get_db()
    db.execute(
        """
        INSERT INTO dias (data, status, nota, horarios) VALUES (?, ?, ?, ?)
        ON CONFLICT(data) DO UPDATE SET status = excluded.status, nota = excluded.nota, horarios = excluded.horarios
        """,
        (data_str, status, nota, json.dumps(horarios)),
    )
    db.commit()
    return jsonify({"ok": True})


@app.delete("/api/admin/dias/<data_str>")
@login_required
def dia_delete(data_str):
    db = get_db()
    db.execute("DELETE FROM dias WHERE data = ?", (data_str,))
    db.commit()
    return jsonify({"ok": True})


# ---------------------------------------------------------------------------
# Pedidos — tudo protegido (contém dados do cliente)
# ---------------------------------------------------------------------------
def _pedido_to_dict(row):
    return {
        "id": row["id"],
        "cliente_nome": row["cliente_nome"],
        "cliente_whatsapp": row["cliente_whatsapp"],
        "servico": row["servico"],
        "data": row["data"],
        "status": row["status"],
        "observacoes": row["observacoes"],
        "criado_em": row["criado_em"],
    }


@app.get("/api/admin/pedidos")
@login_required
def pedidos_list():
    mes = request.args.get("mes", "")
    db = get_db()
    if mes:
        rows = db.execute(
            "SELECT * FROM pedidos WHERE data LIKE ? ORDER BY data, id",
            (f"{mes}-%",),
        ).fetchall()
    else:
        rows = db.execute("SELECT * FROM pedidos ORDER BY data, id").fetchall()
    return jsonify([_pedido_to_dict(r) for r in rows])


@app.post("/api/admin/pedidos")
@login_required
def pedido_create():
    body = request.get_json(silent=True) or {}
    cliente_nome = (body.get("cliente_nome") or "").strip()
    data_str = (body.get("data") or "").strip()
    status = body.get("status", "pendente")

    if not cliente_nome:
        return jsonify({"erro": "nome do cliente é obrigatório"}), 400
    try:
        datetime.strptime(data_str, "%Y-%m-%d")
    except ValueError:
        return jsonify({"erro": "data inválida, use YYYY-MM-DD"}), 400
    if status not in PEDIDO_STATUS:
        return jsonify({"erro": "status inválido"}), 400

    db = get_db()
    cursor = db.execute(
        """
        INSERT INTO pedidos
            (cliente_nome, cliente_whatsapp, servico, data, status, observacoes, criado_em)
        VALUES (?, ?, ?, ?, ?, ?, ?)
        """,
        (
            cliente_nome,
            body.get("cliente_whatsapp", ""),
            body.get("servico", ""),
            data_str,
            status,
            body.get("observacoes", ""),
            datetime.utcnow().isoformat(timespec="seconds"),
        ),
    )

    if body.get("marcar_ocupado") and status in ("pendente", "confirmado"):
        db.execute(
            """
            INSERT INTO dias (data, status, nota) VALUES (?, 'ocupado', '')
            ON CONFLICT(data) DO UPDATE SET status = 'ocupado'
            """,
            (data_str,),
        )

    db.commit()
    return jsonify({"ok": True, "id": cursor.lastrowid})


@app.put("/api/admin/pedidos/<int:pedido_id>")
@login_required
def pedido_update(pedido_id):
    body = request.get_json(silent=True) or {}
    db = get_db()
    existente = db.execute("SELECT * FROM pedidos WHERE id = ?", (pedido_id,)).fetchone()
    if existente is None:
        return jsonify({"erro": "pedido não encontrado"}), 404

    cliente_nome = (body.get("cliente_nome") or existente["cliente_nome"]).strip()
    data_str = (body.get("data") or existente["data"]).strip()
    status = body.get("status", existente["status"])

    try:
        datetime.strptime(data_str, "%Y-%m-%d")
    except ValueError:
        return jsonify({"erro": "data inválida, use YYYY-MM-DD"}), 400
    if status not in PEDIDO_STATUS:
        return jsonify({"erro": "status inválido"}), 400

    db.execute(
        """
        UPDATE pedidos
        SET cliente_nome = ?, cliente_whatsapp = ?, servico = ?, data = ?, status = ?, observacoes = ?
        WHERE id = ?
        """,
        (
            cliente_nome,
            body.get("cliente_whatsapp", existente["cliente_whatsapp"]),
            body.get("servico", existente["servico"]),
            data_str,
            status,
            body.get("observacoes", existente["observacoes"]),
            pedido_id,
        ),
    )

    if body.get("marcar_ocupado") and status in ("pendente", "confirmado"):
        db.execute(
            """
            INSERT INTO dias (data, status, nota) VALUES (?, 'ocupado', '')
            ON CONFLICT(data) DO UPDATE SET status = 'ocupado'
            """,
            (data_str,),
        )

    db.commit()
    return jsonify({"ok": True})


@app.delete("/api/admin/pedidos/<int:pedido_id>")
@login_required
def pedido_delete(pedido_id):
    db = get_db()
    db.execute("DELETE FROM pedidos WHERE id = ?", (pedido_id,))
    db.commit()
    return jsonify({"ok": True})


init_db()

if __name__ == "__main__":
    app.run(debug=True, port=5050, use_reloader=False)
