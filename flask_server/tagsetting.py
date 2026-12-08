from flask import Blueprint, jsonify, redirect, render_template, request, session, url_for
from requests.exceptions import RequestException
from telebot.apihelper import ApiException

from config import TELEGRAM_CHAT_ID
from telegram_bot.bot import bot
from telegram_bot.tg_db.db_controllers.at_user_tag_controller import TagChange
from telegram_bot.tg_db.db_controllers.tag_controller import get_tag_catalog, get_tag_member_ids
from telegram_bot.tg_db.db_controllers.user_controller import (
    add_tag_to_user_by_tg,
    delete_tag_from_user_by_tg,
    get_user_tags_by_tg_id,
)


tagsetting_bp = Blueprint("tagsetting_bp", __name__)

_TAG_CHANGE_RESPONSES = {
    TagChange.ADDED: ("Тег добавлен", 200),
    TagChange.ALREADY_ASSIGNED: ("У вас уже есть этот тег", 409),
    TagChange.REMOVED: ("Тег удалён", 200),
    TagChange.NOT_ASSIGNED: ("У вас нет этого тега", 404),
    TagChange.FAILED: ("Не удалось изменить тег. Попробуйте ещё раз.", 500),
}


def _session_tg_id():
    user = session.get("user") or {}
    try:
        return int(user.get("id"))
    except (TypeError, ValueError):
        return None


def _member_name(tg_id):
    try:
        member = bot.get_chat_member(TELEGRAM_CHAT_ID, tg_id).user
        if member.username:
            return f"@{member.username}"
        full_name = " ".join(filter(None, (member.first_name, member.last_name)))
        if full_name:
            return full_name
    except (ApiException, RequestException):
        pass
    return f"Telegram ID {tg_id}"


@tagsetting_bp.get("/tagsetting")
def tagsetting_page():
    if _session_tg_id() is None:
        return redirect(url_for("entry_telegram_bp.home"))
    return render_template("tagsetting.html")


@tagsetting_bp.get("/tagsetting/get_tags")
def get_tags():
    if _session_tg_id() is None:
        return {"message": "Пользователь не найден"}, 404
    return jsonify(get_tag_catalog())


@tagsetting_bp.get("/tagsetting/get_user_tags")
def get_user_tags():
    tg_id = _session_tg_id()
    if tg_id is None:
        return {"message": "Пользователь не найден"}, 404
    return jsonify(get_user_tags_by_tg_id(tg_id=tg_id))


@tagsetting_bp.get("/tagsetting/get_tag_members")
def get_tag_members():
    tg_id = _session_tg_id()
    if tg_id is None:
        return {"message": "Пользователь не найден"}, 404

    tag = request.args.get("tag")
    if not tag:
        return {"message": "Тег не указан"}, 400

    member_ids = get_tag_member_ids(tag)
    if member_ids is None:
        return {"message": "Тег не найден"}, 404

    members = [
        {
            "name": _member_name(member_id),
            "is_self": member_id == tg_id,
            "avatar_url": url_for("poker_bp.avatar", tg_id=member_id),
        }
        for member_id in member_ids
    ]
    members.sort(key=lambda member: (not member["is_self"], member["name"].casefold()))
    return jsonify(members)


def _change_tag(update):
    tg_id = _session_tg_id()
    if tg_id is None:
        return {"message": "Пользователь не найден"}, 404

    data = request.get_json(silent=True)
    tag = data.get("tag") if isinstance(data, dict) else None
    if not isinstance(tag, str) or not tag:
        return {"message": "Тег не указан"}, 400
    if len(tag) > 25:
        return {"message": "Название тега должно быть не длиннее 25 символов"}, 400

    result = update(tg_id=tg_id, tag_name=tag)
    if result is None:
        return {"message": "Пользователь не найден"}, 404

    message, status = _TAG_CHANGE_RESPONSES[result]
    return {"message": message}, status


@tagsetting_bp.post("/tagsetting/add_tag_to_user")
def add_tag_to_user():
    return _change_tag(add_tag_to_user_by_tg)


@tagsetting_bp.post("/tagsetting/delete_tag_from_user")
def delete_tag_from_user():
    return _change_tag(delete_tag_from_user_by_tg)
