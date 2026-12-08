from ..import session_scope
from ..models.tg_user import TelegramUser
from .at_user_tag_controller import add_user_tag, create_at_user_tag, remove_user_tag

def set_follow_status(tg_id, status):
    with session_scope() as session:
        user = session.query(TelegramUser).filter_by(tg_id=tg_id).first()
        if user is not None:
            user.ds_follower = status
            session.commit()
            return True
        return False

def get_followers():
    with session_scope() as session:
        followers = session.query(TelegramUser).filter_by(ds_follower=True).all()
        return [f.tg_id for f in followers]

def get_user(tg_id):
    '''
    :param tg_id:
    :return:
    will create if not create
    '''
    with session_scope() as session:
        user = session.query(TelegramUser).filter_by(tg_id=tg_id).first()
        if user is None:
            user = TelegramUser(tg_id=tg_id)
            session.add(user)
            session.commit()
        return user.to_dict()

def find_user_by_tg_id(tg_id:int, return_user:bool=False)->bool:
    with session_scope() as session:
        user = session.query(TelegramUser).filter_by(tg_id=tg_id).first()
        if user is not None:
            if return_user:
                return user.to_dict()
            return True
        return False

def get_user_tags_by_tg_id(tg_id):
    with session_scope() as session:
        user = session.query(TelegramUser).filter_by(tg_id=tg_id).first()
        return [at.tag.tag for at in user.at_user_tag]

def add_tag_to_user_by_tg(tg_id, tag_name):
    user = find_user_by_tg_id(tg_id, return_user=True)
    if not user:
        return None
    return add_user_tag(user_id=user['id'], tag_name=tag_name)

def add_tag_to_user(user_id, tag_name):
    return create_at_user_tag(user_id=user_id, tag_name=tag_name)

def delete_tag_from_user_by_tg(tg_id, tag_name):
    user = find_user_by_tg_id(tg_id, return_user=True)
    if not user:
        return None
    return remove_user_tag(user_id=user['id'], tag_name=tag_name)
