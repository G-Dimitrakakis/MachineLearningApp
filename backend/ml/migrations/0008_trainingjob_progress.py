from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("ml", "0007_trainingjob_is_hidden")]

    operations = [
        migrations.AddField(
            model_name="trainingjob",
            name="progress",
            field=models.JSONField(blank=True, default=dict),
        ),
    ]
