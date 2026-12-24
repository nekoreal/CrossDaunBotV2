import json

from flask import Flask, config, render_template, request, redirect, url_for
from sqlalchemy import func
from datetime import date, timedelta, datetime
from config import TELEGRAM_TOKEN
from rabbitmq import queue_sender
from telegram_bot.tg_db import session_scope
from telegram_bot.tg_db.models.tg_user import TelegramUser
from telegram_bot.tg_db.models.tg_teg import TelegramTag
from telegram_bot.tg_db.models.tg_at_user_tag import UserTagAssociation
from telegram_bot.tg_db.models.daily_statistic import DailyStatistic
from telegram_bot.tg_db.db_controllers.daily_statistic_controller import (
    get_daily_stat,
    get_user_stats_period,
    get_group_stat_by_date,
    get_group_stats_period,
)
from telegram_bot.bot import bot
from config import TELEGRAM_CHAT_ID, FLASK_SECRET_KEY , FLASK_PORT
from telegram_bot.tg_utils.avatar import get_and_resize_chat_photo
from telegram_bot.handlers.statistics import get_day_msg_count
app = Flask(__name__)
app.config["TELEGRAM_BOT_TOKEN"] = TELEGRAM_TOKEN
app.config["SECRET_KEY"] = FLASK_SECRET_KEY  

from flask_socketio import SocketIO
socketio = SocketIO(app, cors_allowed_origins="*")

from flask_server.telegram_auth import entry_telegram_bp
from flask_server.voting import voting_bp
from flask_server.gallery import gallery_bp
from flask_server.poker import poker_bp
from flask_server.wordle import wordle_bp
from flask_server.quoridor import quoridor_bp
from flask_server.tagsetting import tagsetting_bp

app.register_blueprint(gallery_bp)  
app.register_blueprint(entry_telegram_bp)  
app.register_blueprint(voting_bp)
app.register_blueprint(poker_bp)
app.register_blueprint(wordle_bp)
app.register_blueprint(quoridor_bp)
app.register_blueprint(tagsetting_bp)


from collections import defaultdict

ACTIVITY_TYPES = (
    ("msg_count", "Текст"),
    ("photo_count", "Фото"),
    ("video_count", "Видео"),
    ("sticker_count", "Стикеры"),
    ("nya_count", "nya"),
)

def aggregate_list(stats_list):
            agg = defaultdict(lambda: {"msg":0,"photo":0,"video":0,"sticker":0,"nya":0,"total":0})
            for s in stats_list:
                a = agg[s.user_id]
                a["msg"] += s.msg_count
                a["photo"] += s.photo_count
                a["video"] += s.video_count
                a["sticker"] += s.sticker_count
                a["nya"] += s.nya_count
                a["total"] += s.msg_count + s.photo_count + s.video_count + s.sticker_count + s.nya_count
            return agg

def parse_device_type(user_agent):
    user_agent = user_agent.lower()
    if 'mobile' in user_agent:
        return 'mobile'
    elif 'tablet' in user_agent:
        return 'tablet'
    elif 'bot' in user_agent or 'crawler' in user_agent:
        return 'bot'
    else:
        return 'desktop'

@app.route('/')
def index_home():
    return redirect(url_for("entry_telegram_bp.home"))

@app.route('/stats')
def stats():
    user_data = [
    {
        'request_time': datetime.now().isoformat(),
        'endpoint': '/',
        'method': request.method,
    },{
        'ip': request.remote_addr,
        'real_ip': request.headers.get('X-Real-IP', request.remote_addr),
        'forwarded_for': request.headers.get('X-Forwarded-For', ''),
    },{
        'user_agent': request.headers.get('User-Agent', ''),
        'platform': request.user_agent.platform if hasattr(request, 'user_agent') else 'Unknown',
        'browser': request.user_agent.browser if hasattr(request, 'user_agent') else 'Unknown',
        'language': request.headers.get('Accept-Language', ''),
        'encoding': request.headers.get('Accept-Encoding', ''),
    },
    {
        'device_type': parse_device_type(request.headers.get('User-Agent', '')),
    }
    ]
    queue_sender("tg_notify", type="request", body=user_data)

    today = date.today()
    month_start = today.replace(day=1)

    
    with session_scope() as session:
        users = session.query(TelegramUser).all()
 
        stats_month = session.query(DailyStatistic).filter(
            DailyStatistic.date.between(month_start, today)
        ).all()
        daily_activity = defaultdict(lambda: [0] * len(ACTIVITY_TYPES))
        for stat in stats_month:
            counts = daily_activity[stat.date]
            for index, (field, _) in enumerate(ACTIVITY_TYPES):
                counts[index] += getattr(stat, field)
 
        month_map = aggregate_list(stats_month)  

        users_data = []
        for user in users:
            d = user.to_dict() 
            
            try:
                member = bot.get_chat_member(TELEGRAM_CHAT_ID, user.tg_id)
                username= member.user.username or member.user.first_name or user.tg_id 
            except:
                username=f"ID:{user.tg_id}"

            m = month_map.get(user.id, {})
            d["month_messages"] = m.get("msg", 0)
            d["month_photos"] = m.get("photo", 0)
            d["month_videos"] = m.get("video", 0)
            d["month_stickers"] = m.get("sticker", 0)
            d["month_nya"] = m.get("nya", 0)
            d["month_total"] = m.get("total", 0)
            d["username_plain"] = username
            d["profile_url"] = f"tg://user?id={user.tg_id}"
            d["avatar"] = f"https://t.me/i/userpic/320/{username}.jpg" if username else "https://ui-avatars.com/api/?name=?"

            users_data.append(d)
 
    users_data = sorted(users_data, key=lambda x: x["msg_count"], reverse=True)
      
    
    data={
        "users": users_data,
        "today_msg_count": sum(daily_activity[today]),
        "month_start": month_start,
        "today": today,
        "all_time_msg": sum( u['msg_count'] for u in users_data),
        "month_user": max(users_data, key=lambda x: x["month_messages"]) if users_data else None,
    }  
    return render_template('statistic.html', data=data, chart=activity_chart(month_start, today, daily_activity))


WEEKDAYS = (
    ('Пн', 'понедельник'), ('Вт', 'вторник'), ('Ср', 'среда'),
    ('Чт', 'четверг'), ('Пт', 'пятница'), ('Сб', 'суббота'), ('Вс', 'воскресенье'),
)


def activity_chart(start, end, daily):
    days = (end - start).days + 1
    pattern, unit = '%d.%m', 'По дням'
    if days > 1096:
        pattern, unit = '%Y', 'По годам'
    elif days > 92:
        pattern, unit = '%m.%Y', 'По месяцам'
    elif start.year != end.year:
        pattern = '%d.%m.%Y'
    counts = {}
    cursor = start
    while cursor <= end:
        weekday = WEEKDAYS[cursor.weekday()] if days <= 92 else ('', '')
        counts[cursor.strftime(pattern)] = ([0] * len(ACTIVITY_TYPES), weekday)
        if days > 1096:
            cursor = date(cursor.year + 1, 1, 1)
        elif days > 92:
            cursor = (cursor.replace(day=1) + timedelta(days=32)).replace(day=1)
        else:
            cursor += timedelta(days=1)
    for day, values in daily.items():
        bucket, _ = counts[day.strftime(pattern)]
        for index, value in enumerate(values):
            bucket[index] += value
    points = [(label, sum(values), values, weekday) for label, (values, weekday) in counts.items()]
    return dict(
        points=points, peak=max(point[1] for point in points),
        total=sum(point[1] for point in points), start=start, end=end,
        unit=unit, types=ACTIVITY_TYPES,
    )


@app.get('/stats/chart')
def stats_chart():
    try:
        start = date.fromisoformat(request.args.get('start', ''))
        end = date.fromisoformat(request.args.get('end', ''))
        user_id = int(request.args['user']) if request.args.get('user') else None
    except ValueError:
        return 'Проверьте даты и участника.', 400
    if not start <= end <= date.today():
        return 'Начало периода должно быть до его конца, а конец — не позже сегодня.', 400
    with session_scope() as session:
        if user_id is not None and (not 0 < user_id <= 2147483647 or not session.get(TelegramUser, user_id)):
            return 'Участник не найден.', 400
        s = DailyStatistic
        totals = [func.sum(getattr(s, field)) for field, _ in ACTIVITY_TYPES]
        query = session.query(s.date, *totals).filter(s.date.between(start, end))
        if user_id is not None:
            query = query.filter(s.user_id == user_id)
        daily = {day: values for day, *values in query.group_by(s.date)}
    return render_template('_activity_chart.html', chart=activity_chart(start, end, daily))

def run_flask():
    app.run(debug=False, host='0.0.0.0', port=FLASK_PORT)
