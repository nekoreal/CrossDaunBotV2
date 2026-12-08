from enum import Enum

from sqlalchemy.exc import SQLAlchemyError

from .. import session_scope
from ..models.tg_at_user_tag import UserTagAssociation
from ..models.tg_teg import TelegramTag


class TagChange(Enum):
    ADDED = "added"
    ALREADY_ASSIGNED = "already_assigned"
    REMOVED = "removed"
    NOT_ASSIGNED = "not_assigned"
    FAILED = "failed"


def add_user_tag(user_id, tag_name):
    try:
        with session_scope() as session:
            tag = session.query(TelegramTag).filter_by(tag=tag_name).first()
            if tag is None:
                tag = TelegramTag(tag=tag_name)
                session.add(tag)
            elif session.query(UserTagAssociation).filter_by(user_id=user_id, tag_id=tag.id).first():
                return TagChange.ALREADY_ASSIGNED
            session.add(UserTagAssociation(user_id=user_id, tag=tag))
    except SQLAlchemyError:
        return TagChange.FAILED
    return TagChange.ADDED


def remove_user_tag(user_id, tag_name):
    try:
        with session_scope() as session:
            tag = session.query(TelegramTag).filter_by(tag=tag_name).first()
            if tag is None:
                return TagChange.NOT_ASSIGNED
            deleted = session.query(UserTagAssociation).filter_by(user_id=user_id, tag_id=tag.id).delete()
    except SQLAlchemyError:
        return TagChange.FAILED
    return TagChange.REMOVED if deleted else TagChange.NOT_ASSIGNED


def create_at_user_tag(user_id, tag_name: str):
    result = add_user_tag(user_id, tag_name)
    return {
        TagChange.ADDED: f"Связь {tag_name} была создана",
        TagChange.ALREADY_ASSIGNED: f"Связь {tag_name} уже есть",
        TagChange.FAILED: "Неверные данные",
    }[result]


def delete_at_user_tag(user_id, tag_name: str):
    result = remove_user_tag(user_id, tag_name)
    return {
        TagChange.REMOVED: f"Связь {tag_name} удалена",
        TagChange.NOT_ASSIGNED: "Такой связи нету",
        TagChange.FAILED: "Ошибка удаления",
    }[result]

