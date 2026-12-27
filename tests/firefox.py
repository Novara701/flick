"""Optional real Firefox check. Requires Selenium, Firefox and geckodriver on PATH."""
import os
from pathlib import Path
from selenium import webdriver
from selenium.webdriver.firefox.service import Service
from selenium.webdriver.support.ui import WebDriverWait
from selenium.webdriver.common.by import By
import shutil

options=webdriver.FirefoxOptions()
options.add_argument('-headless')
options.binary_location=shutil.which('firefox')
driver=webdriver.Firefox(options=options,service=Service(executable_path=shutil.which('geckodriver')))
def css(selector):
    return WebDriverWait(driver,35).until(lambda d: d.find_element(By.CSS_SELECTOR,selector))
def btn(text):
    return WebDriverWait(driver,35).until(lambda d:d.find_element(By.XPATH,"//button[normalize-space(.)='"+text+"']"))
try:
    driver.get('http://localhost:3000')
    host=driver.current_window_handle
    code=css('.code b').text.replace(' ','')
    driver.switch_to.new_window('tab')
    guest=driver.current_window_handle
    driver.get('http://localhost:3000')
    btn('Enter a code instead').click()
    css('input[inputmode]').send_keys(code)
    btn('Connect').click()
    driver.switch_to.window(host)
    btn('Allow').click()
    driver.switch_to.window(guest)
    btn('Choose Photos & Videos')
    css('input[accept]').send_keys(str(Path('tests/fixtures/scenes.webp').resolve()))
    btn('Send').click()
    driver.switch_to.window(host)
    img=css('.tile img')
    assert driver.execute_script('return arguments[0].naturalWidth',img)==720
    print('Firefox manual approval, transfer, and WebP rendering passed')
except:
    print(driver.find_element(By.TAG_NAME,'body').text)
    raise
finally:
    driver.quit()
